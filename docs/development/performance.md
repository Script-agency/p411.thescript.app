# Нагрузочное тестирование MVP (PERF-01)

Актуально на **28.12.2026**. Документ описывает генератор данных, k6-сценарии, локальный воспроизводимый прогон, пороги производительности и ограничения офлайн-окружения. Пул PostgreSQL и `query_timeout` настраиваются через env (`M-14`).

## 1. Цели и пороги

| Область | Требование |
| --- | --- |
| Глобальный поиск (`GET /search`) | p95 ≤ 2000 мс, типичное (p50) ≤ 1000 мс |
| Подсказки (`GET /search/suggest`) | p95 ≤ 300 мс |
| Обычные API (список с фильтрами, запись, категории, теги, профиль, вход) | p95 ≤ 300 мс, p99 ≤ 1000 мс |
| Ошибки запросов | менее 1% |

Глубокая offset-пагинация поиска ограничена `from + size <= 10 000` (`SEARCH_RESULT_WINDOW_EXCEEDED`); переход вперёд в UI использует cursor `search_after`, что защищает Elasticsearch `max_result_window` и снижает деградацию глубоких страниц (`M-07`).

## 2. Генератор тестового набора

Скрипт: `apps/api/scripts/perf-generate.mjs`, команда:

```bash
pnpm perf:generate
PERF_ENTRIES=100000 pnpm perf:generate
# или: pnpm --filter @authority/api exec node scripts/perf-generate.mjs --entries 100000
```

Что делает:

- создаёт отдельного автора `perf-author@authority.local` и тестового пользователя для логина `perf-load@example.com` / `PerfLoadPass123!` (Argon2id-хеш как в API);
- пересоздаёт только данные perf-автора: удаляет его записи из PostgreSQL, старые perf-теги и документы из Elasticsearch;
- создаёт 52 тега (`perf-*`) и 100 000 (или `PERF_ENTRIES`) опубликованных записей: 12 тем (SQL, retry, Docker, Elasticsearch, React, NestJS, Redis, Python, Playwright, Kubernetes, TypeScript, Go), статьи/сниппеты, категории из seed, язык, теги, даты за ~год, просмотры, шаблоны; в тексте есть русские/английские слова и идентификаторы `camelCase`/`snake_case`/`kebab-case`;
- вставляет записи и связи пачками в PostgreSQL (примерно 12 с на 100 000 записей) и bulk-индексирует их в Elasticsearch (примерно 30 с, документ повторяет `SearchIndexerService`: `suggest`, `suggest_ngram`, `tags`, `tagsText`, `code`, `bodyMd` и т.д.);
- пишет манифест `.tools/perf/seed.json` (категории, теги, примеры ID, логин, счётчики, длительности), который используют нагрузочные скрипты.

Требования: поднятые `pnpm infra:up`, применённые миграции (`db:migrate`, включая `0008`) и созданный индекс (`pnpm search:ensure`). Документ индексируется напрямую, минуя outbox, чтобы быстро подготовить датасет; обычная синхронизация приложения не меняется.

## 3. k6-сценарии

Каталог `scripts/perf/k6/`:

- `workloads.json` — поисковые запросы, префиксы подсказок, теги и запросы для фильтров;
- `search.js` — сценарии `search` (10 VUs) и `suggest` (5 VUs) с порогами `search_duration: p95<2000, p50<1000`, `suggest_duration: p95<300`;
- `api.js` — `entries_filtered` (категория, тег, язык, тип, даты, шаблон, пагинация, `q`), `entry_detail`, `me`; в `setup()` логинится тестовым пользователем; пороги `api_duration: p95<300, p99<1000`;
- `login.js` — `POST /auth/login` (Argon2id), пороги `api_duration: p95<300, p99<1000`.

Запуск (из каталога сценариев, чтобы `open('./workloads.json')` находил файл):

```bash
cd scripts/perf/k6
k6 run search.js
k6 run api.js
k6 run login.js
```

Переменные k6: `PERF_BASE_URL` (по умолчанию `http://localhost:3000/api/v1`), `K6_VUS`, `K6_DURATION`, `K6_SUGGEST_VUS`, `K6_LOGIN_VUS`, `K6_LOGIN_DURATION`, `PERF_EMAIL`/`PERF_PASSWORD`. Для сценария `login.js` и `me` нужен API с поднятыми лимитами: `RATE_LIMIT_GLOBAL_PER_MINUTE`, `AUTH_RATE_LIMIT_LOGIN_PER_HOUR` (по умолчанию глобально 300/мин и 30 логинов/час на IP).

## 4. Локальный раннер (k6 fallback)

В офлайн-окружении бинарник `k6` не установлен, поэтому добавлен `scripts/perf/run.mjs` (`pnpm perf:load`) на нативном `fetch`: он воспроизводит те же нагрузки и пороги, считает p50/p95/p99, ошибки и RPS, пишет `.tools/perf/report.json` и `.tools/perf/report.md`, код возврата 1 при провале порога. Сценарии Node-раннера: `search`, `suggest`, `entries`, `entry`, `categories`, `tags`, `me`, `login` (по умолчанию `PERF_SCENARIO_DURATION_MS=10000`, `PERF_CONCURRENCY=10`, для логина — 2 VU).

Запуск на выделенном порту API с высокими лимитами (пример для локальной проверки):

```powershell
# отдельный процесс API с ослабленными лимитами и LOG_LEVEL=warn
$env:API_PORT='3100'; $env:LOG_LEVEL='warn'
$env:RATE_LIMIT_GLOBAL_PER_MINUTE='1000000'
$env:AUTH_RATE_LIMIT_LOGIN_PER_HOUR='1000000'
pnpm --filter @authority/api start

# в другом терминале
$env:PERF_BASE_URL='http://localhost:3100/api/v1'
pnpm perf:load
```

Перед серией прогонов на dev-API `/me` и `login` также ограничиваются `AUTH_RATE_LIMIT_*`, поэтому используйте отдельный порт/процесс или поднимите лимиты в `.env` тестового запуска. Для сценария `suggest` суффикс запроса меняется, чтобы большая часть запросов шла мимо 30-секундного Redis-кеша (проверяется «холодный» путь ES+БД).

## 5. Устранённое узкое место

Первый прогон `entries` дал p95 413 мс при пороге 300 мс. Самой медленной оказалась ветка `q` в `GET /entries`: `ILIKE '%...%'` по `title`/`description` на 100 000 записей выполняла seq scan (~360 мс на запрос). Миграция `0008_entries_trgm_search_indexes` добавляет `pg_trgm` и GIN-индексы `entries_title_trgm_idx` / `entries_description_trgm_idx`; `ILIKE` остаётся прежним по семантике, но план запроса переходит на `BitmapOr` по двум триграммным индексам. Повторный прогон: p95 `entries` — 76 мс, RPS 63.7 → 180. Подробности и цифры — в [отчёте PERF-01](../reports/PERF-01-load-report.md) и [ADR-0046](../adr/0046-pg-trgm-entry-list-search.md).

## 6. Ограничения

- Локальные цифры сняты с одного узла (Windows, Ryzen 5 5500, 12 потоков, 32 GB RAM; Elasticsearch single-node с heap 512 MB, PostgreSQL/Redis в Docker) и синтетического набора; на stage/CI результаты будут зависеть от железа.
- `k6` в офлайн-окружении недоступен: локально использован Node-раннер, k6-сценарии лежат в репозитории и готовы для запуска на машине/стенде с установленным k6.
- Нагрузка на загрузку файлов и внешние ИИ-провайдеры не измеряется (исключены по условиям задачи).
- Генератор пишет документы напрямую в Elasticsearch, поэтому проверяет поисковый слой и API, но не скорость outbox-синхронизации при массовой загрузке.
