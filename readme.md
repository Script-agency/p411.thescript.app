# Authority — веб-платформа обмена знаниями

**Authority** («Авторитет») — база знаний для команд разработки: статьи и фрагменты кода в Markdown, категории и теги, полнотекстовый поиск, комментарии, вложения и администрирование. Репозиторий содержит MVP (этап 1): SPA-клиент, REST API, worker фоновых задач, общую инфраструктуру и документацию.

> Исходный черновик ТЗ из ранней версии `readme.md` заменён актуальной редакцией [`docs/Authority_TZ.md`](docs/Authority_TZ.md) (версия 1.2). Полный индекс документации — [`docs/README.md`](docs/README.md).

## Содержание

- [Требования](#требования)
- [Быстрый старт](#быстрый-старт)
- [Полезные адреса](#полезные-адреса)
- [Переменные окружения](#переменные-окружения)
- [Миграции и поисковый индекс](#миграции-и-поисковый-индекс)
- [Команды](#команды)
- [Тесты и проверки](#тесты-и-проверки)
- [Структура репозитория](#структура-репозитория)
- [Документация](#документация)
- [Границы MVP и известные ограничения](#границы-mvp-и-известные-ограничения)
- [Лицензия](#лицензия)

## Требования

- **Node.js** 20 или новее (проверено на v24.20.0; CI и Docker-образы используют Node.js 22);
- **pnpm** 10.34.10 (зафиксировано в `packageManager`, удобно через `corepack enable`);
- **Git**;
- **Docker Desktop / Docker Engine** с Compose v2 — для PostgreSQL 16, Redis 7, Elasticsearch 8.15.3, S3-совместимого Silo, Mailpit и ClamAV;
- свободные локальные порты `3000` (API), `5173` (SPA) и порты инфраструктуры из `.env` (по умолчанию `5432`, `6379`, `9200`, `9000`, `9001`, `1025`, `8025`, `3310`).

## Быстрый старт

```bash
corepack enable
pnpm install
pnpm hooks:install                      # Husky: pre-commit и commit-msg (необязательно, но рекомендуется)

cp .env.example .env                    # Windows PowerShell: Copy-Item .env.example .env
pnpm infra:up                           # PostgreSQL, Redis, Elasticsearch, S3/Silo, Mailpit, ClamAV
pnpm --filter @authority/api db:migrate
pnpm search:ensure
pnpm dev                                # API на :3000 и SPA на :5173
```

В отдельном терминале запустите worker (письма, сканирование вложений, outbox-синхронизация поиска и очистка записей):

```bash
pnpm worker:dev
```

`.env` в корне читают и Docker Compose, и API; переменные окружения процесса имеют приоритет над файлом. Файл `.env` не коммитится — в репозитории есть только шаблон [`.env.example`](.env.example). Для локальной разработки в нём безопасные учебные значения, для stage/production нужны собственные секреты и SMTP/S3.

Если стандартные порты заняты, измените `API_PORT`, `POSTGRES_PORT`, `REDIS_PORT`, `ELASTICSEARCH_PORT` и соответствующие `*_URL`/`S3_*`/`SMTP_*` значения в `.env`.

### Полный стек в Docker

```bash
pnpm stack:up                           # профиль app: API, worker, SPA, миграции
pnpm stack:down
```

SPA в этом режиме доступна на `http://localhost:8080`, Swagger UI — на `http://localhost:8080/api/docs`. Локальный HTTPS-профиль Caddy для проверки stage-конфигурации поднимается командой `pnpm stage:up` (подробнее — [`docs/operations/docker.md`](docs/operations/docker.md)).

## Полезные адреса

| Сервис | Адрес |
| --- | --- |
| SPA (Vite dev) | http://localhost:5173 |
| Регистрация / вход | http://localhost:5173/register, http://localhost:5173/login |
| API | http://localhost:3000/api/v1 |
| Swagger UI / OpenAPI JSON | http://localhost:3000/api/docs, http://localhost:3000/api/docs-json |
| Health-check | http://localhost:3000/api/v1/health/live, `/api/v1/health/ready` |
| Mailpit (письма в dev) | http://localhost:8025 (SMTP `localhost:1025`) |
| S3 Console (Silo) | http://localhost:9001 |
| Elasticsearch | http://localhost:9200 |

## Переменные окружения

Полный список с комментариями — в [`.env.example`](.env.example) и [`docs/development/getting-started.md`](docs/development/getting-started.md); конфигурация валидируется Zod при старте API, при отсутствии обязательной переменной API не запускается. Секреты, пароли и токены не коммитятся и не попадают в документацию.

| Группа | Основные переменные | Назначение |
| --- | --- | --- |
| Общие | `NODE_ENV`, `API_PORT`, `WEB_ORIGIN`, `COOKIE_SECURE`, `TRUST_PROXY`, `VITE_API_URL`, `LOG_LEVEL` | Режим, порт API, разрешённые origin SPA, атрибут Secure у cookie (обязателен `true` при HTTPS-origin), доверие прокси, базовый URL API для SPA, уровень логов |
| Аутентификация | `JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `MAIL_TOKEN_ENCRYPTION_KEY` | Подпись access-токена (≥32 символов; dev/test-значения запрещены в production), время жизни (≤15 мин), срок refresh-сессии, ключ шифрования токенов в очереди писем |
| Rate limits и пароли | `RATE_LIMIT_GLOBAL_PER_MINUTE`, `AUTH_RATE_LIMIT_*`, `AUTH_LOGIN_MAX_FAILURES`, `AUTH_LOGIN_BASE_BLOCK_SECONDS`, `AUTH_LOGIN_MAX_BLOCK_SECONDS`, `AUTH_LOGIN_FAILURE_WINDOW_SECONDS`, `PASSWORD_RESET_TTL_MINUTES`, `EMAIL_VERIFICATION_TTL_MINUTES` | Глобальные и auth-лимиты, антибрутфорс (пара email+IP, backoff), TTL токенов |
| Базы и поиск | `DATABASE_URL`, `DATABASE_POOL_MAX`, `DATABASE_CONNECTION_TIMEOUT_MS`, `DATABASE_IDLE_TIMEOUT_MS`, `DATABASE_QUERY_TIMEOUT_MS`, `REDIS_URL`, `ELASTICSEARCH_URL`, `SEARCH_OUTBOX_POLL_INTERVAL_MS`, `ENTRY_PURGE_POLL_INTERVAL_MS` | Подключение и пул PostgreSQL (`M-14`), Redis, Elasticsearch и интервалы фоновых задач |
| Файлы | `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_FORCE_PATH_STYLE`, `ATTACHMENT_URL_TTL_SECONDS`, `ATTACHMENT_URL_SECRET` | Приватный S3/Silo, срок жизни и отдельный ключ HMAC подписанных ссылок (`M-01`) |
| Почта | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASSWORD` | SMTP-провайдер или Mailpit локально |
| Антивирус | `CLAMAV_HOST`, `CLAMAV_PORT` | Проверка вложений |
| Captcha | `CAPTCHA_PROVIDER`, `CAPTCHA_SECRET`, `CAPTCHA_VERIFY_URL` | Заготовка капчи (`none` по умолчанию) |
| Наблюдаемость | `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE` | Sentry (отключён при пустом DSN) |
| Docker-профили | `POSTGRES_*`, `REDIS_PORT`, `ELASTICSEARCH_PORT`, `ES_JAVA_OPTS`, `S3_BUCKET`, `SMTP_PORT`, `MAILPIT_PORT`, `CLAMAV_PORT`, `WEB_PORT`, `WEB_ORIGIN_DOCKER`, `STAGE_*` | Порты/имена сервисов Compose, профили `app` и `stage` |

Часть лимитов (размеры файлов, число тегов, окно восстановления, минимальная длина пароля) хранится в настройках платформы `/admin/settings`: значение из БД имеет приоритет после первого запуска, а SPA получает актуальные лимиты и файловую политику через `GET /api/v1/settings/public` (`M-16`, `Low-3`).

Для Docker-профиля `app` контейнеры запускаются с `NODE_ENV=production`: замените локальный dev-секрет из `.env.example` на уникальный `JWT_ACCESS_SECRET` (≥32 символов) и явно задайте `COOKIE_SECURE` (`true` для HTTPS, `false` только для локального HTTP). Compose не подставляет эти значения по умолчанию и завершит валидацию с ошибкой, если они не заданы.

## Миграции и поисковый индекс

```bash
pnpm --filter @authority/api db:generate --name <название>   # новая миграция по schema.ts
pnpm --filter @authority/api db:migrate                      # применить миграции
pnpm --filter @authority/api test:db                         # проверить миграции на временной БД
pnpm search:ensure                                           # создать шаблон/индекс entries_v1 и алиас entries
```

Миграции лежат в `apps/api/drizzle` и применяются Drizzle Kit; они forward-only, стратегия отката (резервная копия / отменяющая миграция / `pnpm infra:reset` локально) описана в [`docs/database/schema.md`](docs/database/schema.md). Миграция `0008` включает расширение `pg_trgm` и GIN-индексы для быстрого `q` в списке записей, миграция `0009` добавляет lease `outbox_events.locked_until` для восстановления зависших событий.

## Команды

| Команда | Назначение |
| --- | --- |
| `pnpm dev` | Сборка shared и параллельный запуск API (watch) и SPA (Vite) |
| `pnpm worker:dev` / `pnpm worker:start` | Worker BullMQ в watch-режиме / собранный worker |
| `pnpm build` | Сборка shared, API, web |
| `pnpm lint` / `pnpm typecheck` / `pnpm format:check` | ESLint, TypeScript strict, Prettier |
| `pnpm test` | Unit- и e2e-тесты пакетов (shared, api, web) |
| `pnpm test:db` / `pnpm test:queues` / `pnpm test:search` | Интеграционные тесты БД, очередей, поиска (нужна инфраструктура) |
| `pnpm test:e2e` | Сквозные E2E-сценарии MVP (Playwright или встроенный CDP fallback) |
| `pnpm perf:generate` / `pnpm perf:load` | Генератор данных до 100 000 записей / нагрузочный прогон |
| `pnpm ux:audit` / `pnpm a11y:audit` | Playwright-аудит viewport/тем / доступности (нужен `playwright-core`) |
| `pnpm openapi:validate` | Валидация OpenAPI 3.1 |
| `pnpm infra:up` / `down` / `logs` / `ps` / `reset` | Управление локальной инфраструктурой Docker Compose |
| `pnpm stack:up` / `stack:down` / `stage:up` / `stage:down` | Полный Docker-стек / стек с Caddy HTTPS |

## Тесты и проверки

| Проверка | Результат на 28.12.2026 |
| --- | --- |
| `pnpm test` | shared — 2, web — 237, api — 245 passed / 31 skipped (интеграционные файлы без `RUN_*` пропущены в общем прогоне) |
| `pnpm test:db` / `test:queues` / `test:search` | 8 / 9 / 14 тестов |
| `pnpm test:e2e` | 7 сценариев, 7 passed (локально CDP fallback, в CI — Playwright) |
| `pnpm perf:load` | 8 сценариев на 100 000 записей, все PASS (после миграции `0008`) |
| `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm format:check`, `pnpm openapi:validate`, `docker compose config --quiet` | проходят |

Интеграционные тесты и E2E требуют запущенные `pnpm infra:up`, `pnpm dev`, `pnpm worker:dev`. В офлайн-окружении `playwright-core`, `axe-core` и `k6` могут отсутствовать: E2E и нагрузочный прогон имеют встроенные fallback-раннеры, подробности — в [`docs/development/e2e.md`](docs/development/e2e.md), [`docs/development/performance.md`](docs/development/performance.md) и [`docs/development/ui.md`](docs/development/ui.md).

## Структура репозитория

```text
.
├─ apps/
│  ├─ api/                 NestJS API, worker, Drizzle-схема и SQL-миграции, OpenAPI, тесты
│  └─ web/                 React + TypeScript + Vite SPA, темы, состояния, доступность, тесты
├─ packages/
│  └─ shared/              общие константы и типы
├─ docs/                   ТЗ, проектное решение, ADR, руководства, статус, отчёты
├─ infra/                  init-скрипты PostgreSQL и S3/Silo
├─ docker/                 Dockerfile API/web, nginx и Caddy
├─ scripts/                ux/a11y-аудиты, E2E (`scripts/e2e`), нагрузочные сценарии (`scripts/perf`)
├─ docker-compose.yml      инфраструктура и профили app/stage
├─ .env.example            шаблон окружения без секретов
├─ CONTRIBUTING.md         правила работы с репозиторием
└─ readme.md               этот файл
```

Подробное дерево и назначение модулей — в [`docs/development/repository-structure.md`](docs/development/repository-structure.md), правила ветвления и коммитов — в [`CONTRIBUTING.md`](CONTRIBUTING.md) и [`docs/development/conventions.md`](docs/development/conventions.md).

## Документация

- [`docs/README.md`](docs/README.md) — навигация по всей документации;
- [`docs/Authority_TZ.md`](docs/Authority_TZ.md) — техническое задание v1.2;
- [`docs/user-guide.md`](docs/user-guide.md) — руководство пользователя MVP;
- [`docs/admin-guide.md`](docs/admin-guide.md) — руководство администратора MVP;
- [`docs/CHANGELOG.md`](docs/CHANGELOG.md) — журнал изменений;
- [`docs/reports/MVP-acceptance-report.md`](docs/reports/MVP-acceptance-report.md) — отчёт о приёмке MVP;
- [`docs/reports/code-review-remediation-plan.md`](docs/reports/code-review-remediation-plan.md) — трекер и итоги исправлений по код-ревью (P0–P3);
- [`docs/reports/QA-01-e2e-report.md`](docs/reports/QA-01-e2e-report.md) и [`docs/reports/PERF-01-load-report.md`](docs/reports/PERF-01-load-report.md) — отчёты E2E и нагрузки;
- [`docs/project/status.md`](docs/project/status.md) — текущий статус и известные ограничения.

## Границы MVP и известные ограничения

Реализован этап 1: аккаунты и сессии, профиль и аватар, записи (статьи/сниппеты) с Markdown-предпросмотром, блоками кода и экспортом Markdown, категории/теги/фильтры, полнотекстовый поиск Elasticsearch и подсказки, комментарии, вложения с антивирусом, email-очередь и журнал доставки, администрирование пользователей/таксономии/настроек, журнал аудита, E2E и нагрузочные проверки.

Исправления по итогам код-ревью (P0/P1/P2/P3) выполнены локальными коммитами: безопасность поиска/сессий/загрузок, устойчивость Redis, автоинициализация поискового индекса и восстановление outbox, supply-chain, регрессионные тесты и Docker smoke-job — см. [`docs/reports/code-review-remediation-plan.md`](docs/reports/code-review-remediation-plan.md).

Вне MVP и на последующих этапах: комнаты и приглашения (`RM-*`), ИИ-ключи/чат/RAG (`AI-*`), корпоративные шаблоны (`TPL-*`), аналитика и дашборды (`AN-*`), архивы проектов, версии записей и истории правок. Внешние задачи перед приёмкой — защита ветки GitHub (`INF-01`), внешний stage/деплой (`INF-03`), публикация OpenAPI на stage (`ARC-02`) и дизайн-макеты/ассеты (`DES-01`). Подробный перечень ограничений — в [`docs/project/status.md`](docs/project/status.md) и [`docs/reports/MVP-acceptance-report.md`](docs/reports/MVP-acceptance-report.md).

## Лицензия

Проект распространяется на условиях лицензии Script Agency — см. [`license.md`](license.md).
