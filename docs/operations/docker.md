# Docker-развёртывание

Актуально на **28.12.2026**. Документ описывает локальный и CI-вариант развёртывания приложения в Docker.

## 1. Два режима Compose

### Инфраструктура

Без профиля запускаются только зависимости:

- PostgreSQL;
- Redis;
- Elasticsearch;
- S3-совместимое хранилище Silo;
- Mailpit;
- ClamAV.

```bash
pnpm infra:up
```

### Полный стек

Профиль `app` добавляет:

- `migrate` — одноразовое применение миграций;
- `api` — NestJS API;
- `worker` — BullMQ worker;
- `web` — Nginx со SPA.

```bash
pnpm stack:up
```

Команда выполняет `docker compose --profile app up -d --build`.

Профиль `stage` добавляет Caddy с автоматическим HTTPS и редиректом HTTP→HTTPS:

```bash
pnpm stage:up
```

Для локальной проверки можно использовать `STAGE_DOMAIN=localhost`; Caddy выпустит внутренний сертификат. Для реального stage нужен домен и доступ к Let's Encrypt.

## 2. Адреса локального стека

| Сервис | Адрес |
| --- | --- |
| SPA | http://localhost:8080 (в текущем `.env` используется `WEB_PORT=8088`) |
| API | http://localhost:3000/api/v1 |
| Swagger UI | http://localhost:8080/api/docs |
| OpenAPI JSON | http://localhost:8080/api/docs-json |
| Регистрация | http://localhost:8080/register |
| Вход | http://localhost:8080/login |
| Профиль | http://localhost:8080/me |
| Mailpit | http://localhost:8025 |
| HTTPS (профиль `stage`) | `https://localhost:8443` при локальной настройке; HTTP редиректит на HTTPS |
| PostgreSQL | `localhost:55432` в текущем локальном `.env` |
| Redis | `localhost:56379` в текущем локальном `.env` |

Nginx проксирует `/api/` в сервис `api:3000` и отдаёт SPA для остальных путей. Поэтому `VITE_API_URL` собирается как `/api/v1`. За Caddy/TLS Nginx сохраняет входящие `X-Forwarded-Proto` и `X-Request-Id`, подставляя `$scheme`/`$request_id` только при их отсутствии (`M-13`). Ссылка health в футере SPA и относительные URL аватаров строятся от `apiBaseUrl`/`resolveApiUrl`, поэтому корректны и при отдельном origin API (`Low-2`).

## 3. Docker-образы

### API и worker

`docker/api.Dockerfile`:

- build и prod-deps stages используют `node:22.24.0-alpine`, закреплённый по digest (`P3-3`);
- отдельный prod-deps stage устанавливает только production-зависимости API (`pnpm install --prod --filter @authority/api...`);
- runtime stage — на `alpine:3.22.8` (digest-пин) с `apk upgrade` и пакетом `nodejs` (без npm/corepack и dev-инструментов), содержит собранный API, production-зависимости, Drizzle-схему миграций и OpenAPI-контракт, запускается под пользователем `node`;
- worker использует тот же образ с командой `node apps/api/dist/worker.js`.

Загрузка вложений в API идёт потоково через временный файл в `/tmp/authority-uploads`, а не через 100-МБ буфер в памяти. В контейнере должен быть доступен для записи `/tmp` (стандартный writable temp в runtime-образе); при большом числе одновременных загрузок учитывайте место на диске под временные файлы до 100 МБ каждый (`H-04a`).

Worker сканирует вложения потоково (S3 → `zINSTREAM` → ClamAV) с backpressure и обрабатывает не более 2 системных задач одновременно; 100-МБ буфер в памяти worker-а не создаётся (`H-04b`). Worker также обслуживает DLQ: раз в час удаляет ожидающие dead-letter задачи старше 30 дней и пишет метрику возраста самой старой DLQ-задачи (`M-15`).

### Web

`docker/web.Dockerfile`:

- собирает `apps/web` через Vite (build stage на `node:22.24.0-alpine` с digest-пином);
- копирует статику в `nginx:1.30.9-alpine` (digest-пин) с обновлением Alpine-пакетов (`apk upgrade --no-cache`);
- использует конфигурацию `docker/nginx/default.conf`.

### Миграции

Сервис `migrate` собирается из stage `build` и выполняет:

```bash
pnpm --filter @authority/api db:migrate
```

API и worker стартуют только после успешного завершения `migrate`.

## 4. Переменные окружения

Для контейнеров используется `x-app-environment` в `docker-compose.yml`:

- `DATABASE_URL` указывает на `postgres:5432`; `DATABASE_POOL_MAX`, `DATABASE_CONNECTION_TIMEOUT_MS`, `DATABASE_IDLE_TIMEOUT_MS`, `DATABASE_QUERY_TIMEOUT_MS` передаются из env с дефолтами (`M-14`);
- `REDIS_URL` — на `redis:6379`;
- `ELASTICSEARCH_URL` — на `elasticsearch:9200`;
- `S3_ENDPOINT` — на `minio:9000`;
- `SMTP_HOST` — на `mailpit`, `SMTP_PORT=1025`;
- `SMTP_USER`, `SMTP_PASSWORD` — опциональная SMTP-аутентификация (задаются парой);
- `MAIL_TOKEN_ENCRYPTION_KEY` — опциональный ключ шифрования токенов в email-очереди;
- `ATTACHMENT_URL_SECRET` — опциональный отдельный ключ HMAC для ссылок вложений (≥32 символов; при пустом значении выводится через HKDF из `JWT_ACCESS_SECRET`);
- `CLAMAV_HOST` — на `clamav`.

Пароли и учётные данные берутся из локального `.env` или значений по умолчанию. `JWT_ACCESS_SECRET` и `COOKIE_SECURE` обязательны явно: Compose не подставляет небезопасные значения (`:?`), а API в production отклоняет dev/test-значение `JWT_ACCESS_SECRET` и требует `COOKIE_SECURE=true`, если `WEB_ORIGIN` содержит HTTPS-origin. Поэтому для `pnpm stack:up` замените локальный dev-секрет из `.env.example` на уникальную строку ≥32 символов; для stage нужны отдельные секреты. Письма в Docker-профиле отправляет контейнер `worker` в Mailpit; admin-UI журнала доставки нет, записи доступны в таблице `mail_deliveries`. Подробнее — [Email-сервис и шаблоны](../development/email.md).

## 5. Команды

```bash
pnpm stack:up      # собрать и поднять полный стек
pnpm stack:ps      # статус контейнеров, включая migrate
pnpm stack:logs    # логи профиля app
pnpm stack:down    # остановить приложения и инфраструктуру
pnpm stage:up      # полный стек + Caddy HTTPS
pnpm stage:down    # остановить приложения, инфраструктуру и Caddy
pnpm stage:logs    # логи профилей app и stage
```

Для Caddy используются переменные:

- `STAGE_DOMAIN` — домен;
- `STAGE_HTTP_PORT` — внешний HTTP-порт;
- `STAGE_HTTPS_PORT` — внешний HTTPS-порт.

## 6. Проверено

- Docker-образы API, worker, migrate и web собираются;
- `migrate` завершается с кодом `0`;
- API и worker запускаются в отдельных контейнерах;
- SPA доступна через Nginx;
- `/api/v1/health/live` отвечает `200`;
- `/api/v1/health/ready` отвечает `200`, все зависимости `up`, включая алиас поиска `entries` → `entries_v1`;
- API и worker при старте автоматически идемпотентно создают поисковый шаблон/индекс/алиас (`SearchIndexService.onApplicationBootstrap`), без отдельного init-job;
- Swagger UI и `/api/docs-json` доступны через Nginx;
- задача `system.echo` обработана worker-контейнером;
- HTTPS-профиль Caddy отдаёт SPA, редиректит HTTP на HTTPS и передаёт security-заголовки;
- `/api/v1/health/ready` и Swagger UI доступны через HTTPS-прокси;
- `docker compose config --quiet` проходит с digest-пинами образов; job `smoke` полного стека добавлен в CI и будет проверен в GitHub Actions после push (локально push не выполнялся).

## 7. CI и registry

В [CI workflow](../../.github/workflows/ci.yml) добавлена job `docker`:

- собирает образ API/worker один раз (общий `docker/api.Dockerfile`, два тега) и отдельный web-образ, без дублирующей сборки worker (`P3-2`);
- ограничена по времени (`timeout-minutes: 45`);
- при push в `main` или `dev` публикует образы в GitHub Container Registry;
- теги образов: `<sha>` и имя ветки;
- CI и security workflow используют Node.js 22, как и `node:22.24.0-alpine` в Dockerfile (`P3-2`);
- все GitHub Actions закреплены на commit SHA, Docker-образы (включая сервисы workflow, `semgrep:1.190.0` и `trufflehog:3.101.0`) — на теги версий/digest, `playwright-core` — на `1.66.1`; Dependabot обновляет npm, actions и Docker-образы в Compose/Dockerfile (`P3-3`).

Образы:

- `ghcr.io/<owner>/<repo>-api`;
- `ghcr.io/<owner>/<repo>-worker`;
- `ghcr.io/<owner>/<repo>-web`.

В [CI workflow](../../.github/workflows/ci.yml) также добавлена job `smoke` (`timeout-minutes: 35`, `P3-4`):

- поднимает полный стек `docker compose --profile app up -d --build` (PostgreSQL, Redis, Elasticsearch, Silo, Mailpit, ClamAV, migrate, API, worker, web);
- проверяет, что `migrate` завершился с кодом `0`;
- ждёт `200` от `/api/v1/health/ready` (PostgreSQL, Redis, Elasticsearch с алиасом `entries`, S3);
- выполняет `node apps/api/dist/search/ensure-index.js` внутри API-контейнера (идемпотентный `search:ensure`: алиас `entries` существует, `created: false`), проверяет `/health/live`, Swagger JSON, SPA через Nginx и `/api/v1/health/ready` через прокси, а также статус и лог запуска worker;
- при падении сохраняет `smoke-compose.log` в артефакт `smoke-service-logs`, затем всегда останавливает стек с `down -v --remove-orphans`.

## 8. Stage

HTTPS-профиль `stage` с Caddy подготовлен и проверен локально: HTTP редиректит на HTTPS, TLS-сертификат локально внутренний, на реальном домене Caddy использует Let's Encrypt. Сам внешний stage ещё не развёрнут: не заданы хост, домен, SSH/registry credentials и способ размещения (облако или сервер заказчика).

После выбора площадки нужно:

1. Настроить stage-сервер, DNS и `STAGE_DOMAIN`, выставить `WEB_ORIGIN_DOCKER=https://<домен>`, `COOKIE_SECURE=true` и уникальный `JWT_ACCESS_SECRET` (не dev/test-значение).
2. Добавить секреты `STAGE_HOST`, `STAGE_USER`, `STAGE_SSH_KEY`, `STAGE_APP_DIR` и переменные окружения stage.
3. Развернуть образы из GHCR через Compose или оркестратор.
4. Запустить миграции отдельным шагом.
5. Проверить `/api/v1/health/ready`, Swagger UI и SPA на stage-домене.

До этого `INF-03` остаётся частично завершённой.

## 9. Ограничения

- Runtime-образы API/worker содержат только production-зависимости (`prod-deps` stage), без npm/corepack и dev-инструментов; web использует `nginx:1.30.9-alpine` (digest-пин), оба runtime-образа обновляют Alpine-пакеты при сборке.
- Образы собираются под локальную/CI-площадку `linux/amd64`.
- Stage-деплой и HTTPS reverse proxy не автоматизированы.
- Поисковый индекс/алиас создаётся автоматически при старте API/worker; если в Elasticsearch обнаружен concrete-индекс `entries`, старт останавливается с ошибкой до устранения конфликта (`H-05`).
- `docker compose --profile app up` требует остановить локальный `pnpm dev`, если он занимает порт `3000`.
- Образы в `docker-compose.yml` закреплены по digest; Dependabot обновляет их в `docker/` и корневом `docker-compose.yml`, а digest-пины в workflow-сервисах и security-сканерах пересматриваются при плановом обновлении (`P3-3`).
