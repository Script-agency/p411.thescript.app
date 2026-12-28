# Локальная инфраструктура

Актуально на **28.12.2026**.

Документ описывает локальную среду зависимостей, которая поднимается через Docker Compose.

## 1. Состав

| Сервис | Образ | Контейнер | Порты на хосте | Внутренний порт | Назначение |
| --- | --- | --- | --- | --- | --- |
| `postgres` | `postgres:16-alpine` (digest) | `authority-postgres` | `127.0.0.1:${POSTGRES_PORT:-5432}` | `5432` | Основная БД PostgreSQL |
| `redis` | `redis:7-alpine` (digest) | `authority-redis` | `127.0.0.1:${REDIS_PORT:-6379}` | `6379` | Кеш, очереди, rate limiting |
| `elasticsearch` | `docker.elastic.co/elasticsearch/elasticsearch:8.15.3` (digest) | `authority-elasticsearch` | `127.0.0.1:${ELASTICSEARCH_PORT:-9200}` | `9200` | Полнотекстовый поиск |
| `minio` | `pgsty/silo:RELEASE.2026-12-16T00-00-00Z` (digest) | `authority-minio` | `127.0.0.1:${MINIO_PORT:-9000}`, `127.0.0.1:${MINIO_CONSOLE_PORT:-9001}` | `9000`, `9001` | S3-совместимое объектное хранилище |
| `mailpit` | `axllent/mailpit:v1.35.1` (digest) | `authority-mailpit` | `127.0.0.1:${SMTP_PORT:-1025}`, `127.0.0.1:${MAILPIT_PORT:-8025}` | `1025`, `8025` | SMTP-сервер и веб-интерфейс для разработки |
| `clamav` | `clamav/clamav:1.5.5` (digest) | `authority-clamav` | `127.0.0.1:${CLAMAV_PORT:-3310}` | `3310` | Антивирусная проверка файлов |

Все порты публикуются только на loopback `127.0.0.1`, чтобы сервисы не были доступны из локальной сети.

## 2. Docker-сеть и service names

Создаётся сеть `authority-net` (имя проекта Compose — `authority`).

Внутри этой сети приложения и worker-процессы обращаются к сервисам по именам:

- `postgres:5432`;
- `redis:6379`;
- `elasticsearch:9200`;
- `minio:9000`;
- `mailpit:1025`;
- `clamav:3310`.

С хоста эти же сервисы доступны через `localhost` и опубликованные порты. Значения по умолчанию заданы в [`.env.example`](../../.env.example). Локальный файл `.env` может переопределить порты, если стандартные заняты.

> В текущем рабочем окружении файл `.env` использует `POSTGRES_PORT=55432` и `REDIS_PORT=56379`, потому что стандартные порты заняты другим локальным проектом. Эти значения не коммитятся и не являются общими настройками для всех разработчиков.

## 3. Тома

| Том | Сервис | Что хранится |
| --- | --- | --- |
| `postgres_data` | PostgreSQL | База данных |
| `redis_data` | Redis | AOF-файлы Redis |
| `elasticsearch_data` | Elasticsearch | Индекс и состояние кластера |
| `minio_data` | Silo/MinIO | S3-бакеты и объекты |
| `clamav_data` | ClamAV | База антивирусных сигнатур |

Тома сохраняются при `docker compose down` и удаляются только командой `pnpm infra:reset` или `docker compose down -v`.

## 4. Инициализация сервисов

### PostgreSQL

При первом создании тома выполняются SQL-скрипты из `infra/postgres/init`:

- создаётся расширение `citext`;
- создаётся расширение `pgcrypto`.

Пользователь, пароль и имя БД берутся из переменных `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`. Значения по умолчанию — только для локальной разработки.

### S3-хранилище

Сервис называется `minio`, но использует образ [`pgsty/silo`](https://github.com/pgsty/silo) — поддерживаемый S3-совместимый форк MinIO. Причина замены описана в [ADR-0004](../adr/0004-object-storage-silo.md).

При старте контейнера `infra/silo/start.sh`:

1. ждёт готовности S3 API;
2. настраивает alias `local`;
3. создаёт бакет `${S3_BUCKET:-authority}`;
4. выставляет бакету приватный доступ (`anonymous set none`);
5. запускает сервер.

Бакет по умолчанию: `authority`. Прямой публичный доступ к нему закрыт.

### Mailpit

SMTP слушает `1025`, веб-интерфейс — `8025`. Данные почтовых сообщений предназначены только для разработки и не считаются постоянным хранилищем.

API и worker используют Mailpit как SMTP-провайдер в dev: API ставит письмо в очередь `authority-mail`, worker отправляет его через `SMTP_HOST=localhost`, `SMTP_PORT=1025`. Для писем должен быть запущен `pnpm worker:dev`. Аутентификация Mailpit не требуется; `SMTP_USER`/`SMTP_PASSWORD` и `MAIL_TOKEN_ENCRYPTION_KEY` описаны в [Email-сервисе и шаблонах](email.md). Рекомендации для stage/production — в [Доставляемости писем](../operations/email-deliverability.md).

### ClamAV

При первом запуске контейнер загружает антивирусные базы. Базы лежат в томе `clamav_data`, поэтому повторный запуск не требует повторной загрузки. Для проверки доступны `clamdcheck.sh` и `clamdscan`.

## 5. Команды

```bash
pnpm infra:up     # поднять и дождаться health-check всех сервисов
pnpm infra:ps     # статус контейнеров
pnpm infra:logs   # логи всех сервисов
pnpm infra:down   # остановить и удалить контейнеры, сохранив тома
pnpm infra:reset  # остановить, удалить контейнеры и тома
```

Прямые команды Compose также работают:

```bash
docker compose up -d --wait
docker compose ps
docker compose logs -f
docker compose down
```

## 6. Проверка после запуска

```bash
docker compose ps
```

Все сервисы должны иметь статус `healthy`.

Проверка PostgreSQL:

```bash
docker compose exec -T postgres pg_isready -U authority -d authority
```

Проверка Redis:

```bash
docker compose exec -T redis redis-cli ping
```

Проверка Elasticsearch:

```bash
curl http://localhost:9200/_cluster/health
```

Проверка бакета S3:

```bash
docker compose exec -T minio sh -c "mc ls local"
docker compose exec -T minio sh -c "mc anonymous get local/authority"
```

Ожидаемый результат: бакет `authority` существует, доступ — `private`.

Проверка Mailpit:

```bash
curl http://localhost:8025/livez
```

Проверка ClamAV:

```bash
docker compose exec -T clamav clamdcheck.sh
docker compose exec -T clamav clamdscan --version
```

## 7. Подключение приложений

### С хоста

При запуске API и worker-процессов на хосте используются адреса `localhost`:

```text
DATABASE_URL=postgresql://authority:authority_dev_password@localhost:5432/authority
REDIS_URL=redis://localhost:6379
ELASTICSEARCH_URL=http://localhost:9200
S3_ENDPOINT=http://localhost:9000
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_FROM=Authority <noreply@authority.local>
CLAMAV_HOST=localhost
CLAMAV_PORT=3310
```

Для реального SMTP-провайдера дополнительно задаются `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`; `MAIL_TOKEN_ENCRYPTION_KEY` опционален. Письма в dev отправляются worker-ом, поэтому без него сообщения остаются в очереди.

При переопределении портов в `.env` нужно синхронно изменить и URL подключения.

### Устойчивость Redis-клиента

API создаёт ленивое подключение ioredis с `retryStrategy` (задержка растёт от 200 мс до 5 с) и `enableOfflineQueue: false`. При временном сбое Redis сервисы не падают: rate limiting и антибрутфорс переходят на in-memory fallback, кеш настроек читается из PostgreSQL, а после восстановления Redis клиент автоматически переподключается и возвращается к общим счётчикам. `RateLimitService` не роняет запуск API, если Redis недоступен в момент старта (`H-02`).

### Из контейнеров приложений

Если API или worker запускаются внутри `authority-net`, используются service names: `postgres`, `redis`, `elasticsearch`, `minio`, `mailpit`, `clamav`.

API и worker можно запускать на хосте (`pnpm dev`, `pnpm worker:dev`) или в Docker-профиле `app` (`pnpm stack:up`), который поднимает `migrate`, `api`, `worker` и `web`.

## 8. Безопасность локальной среды

- Сервисы доступны только на `127.0.0.1`.
- Пароли в `.env.example` — учебные и предназначены только для локального запуска.
- В Elasticsearch отключена встроенная security-аутентификация для упрощения разработки.
- Redis запущен без пароля.
- Mailpit не имеет аутентификации.
- Эти настройки нельзя переносить в production.

Для production используются отдельные конфигурации, секреты, TLS и сетевые политики. Требования — в [security baseline](../security/security-baseline.md) и [ТЗ](../Authority_TZ.md).

## 9. Известные ограничения

- Локальный запуск по умолчанию использует `pnpm dev` и `pnpm worker:dev` на хосте; полный стек с API/worker/web/migrate поднимается через `pnpm stack:up` (профиль `app`).
- `health/ready` проверяет PostgreSQL, Redis, Elasticsearch (включая алиас `entries`) и S3; при недоступности зависимости возвращается `503`.
- Образы Mailpit, ClamAV и базовые образы Dockerfile закреплены версиями и digest (`P3-3`); Dependabot отслеживает Docker-образы в `docker-compose.yml` и `docker/`, а digest-пины сервисов внутри CI workflow обновляются при плановом пересмотре.
- CI использует Node.js 22 (как и `node:22.24.0-alpine` в Dockerfile), образ API/worker собирается один раз с двумя тегами, job `docker` ограничена `timeout-minutes: 45` (`P3-2`), job `smoke` проверяет полный Docker Compose стек (`P3-4`).
- При первом запуске ClamAV требуется время на загрузку сигнатур.

## 10. Troubleshooting

### `Bind for 0.0.0.0:5432 failed: port is already allocated`

Стандартный порт PostgreSQL уже занят. Задайте свободный порт в `.env`, например:

```dotenv
POSTGRES_PORT=55432
DATABASE_URL=postgresql://authority:authority_dev_password@localhost:55432/authority
```

Аналогично для Redis и других сервисов.

### Сервис долго не становится healthy

Проверьте логи:

```bash
docker compose logs <service>
```

Для Elasticsearch увеличьте `ES_JAVA_OPTS` и лимит памяти контейнера. Для ClamAV проверьте загрузку антивирусных баз в логах.

### Docker daemon недоступен

Убедитесь, что Docker Desktop запущен и `docker info` отвечает.
