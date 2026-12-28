# Backend foundation

Актуально на **28.12.2026**. Документ описывает базовый каркас API, реализованный в задаче `INF-04`.

## 1. Конфигурация

API загружает `.env` через `@nestjs/config` и валидирует переменные окружения через Zod. Значения из окружения процесса имеют приоритет над файлом.

Поддерживаются пути:

- `.env` в рабочем каталоге;
- `../../.env` — корень репозитория при запуске из `apps/api`;
- `.env` в корне репозитория относительно расположения кода.

Обязательные переменные:

- `DATABASE_URL`;
- `REDIS_URL`;
- `ELASTICSEARCH_URL`;
- `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`;
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`;
- `CLAMAV_HOST`, `CLAMAV_PORT`.

Необязательные:

- `DATABASE_POOL_MAX` (по умолчанию 10), `DATABASE_CONNECTION_TIMEOUT_MS` (5000), `DATABASE_IDLE_TIMEOUT_MS` (30000), `DATABASE_QUERY_TIMEOUT_MS` (15000) — настройки пула PostgreSQL и таймаутов запросов (`M-14`);
- `SMTP_USER`, `SMTP_PASSWORD` — SMTP-аутентификация; задаются только парой;
- `MAIL_TOKEN_ENCRYPTION_KEY` — отдельный ключ (минимум 32 символа) для шифрования токенов в email-очереди; если не задан, используется производный ключ из `JWT_ACCESS_SECRET`;
- `ATTACHMENT_URL_SECRET` — отдельный ключ HMAC (минимум 32 символа) для подписанных ссылок вложений; если не задан, ключ выводится через HKDF из `JWT_ACCESS_SECRET` с доменным разделением;
- `SENTRY_DSN`;
- `SENTRY_ENVIRONMENT`;
- `SENTRY_TRACES_SAMPLE_RATE`.

Если обязательная переменная отсутствует или имеет неверный формат, приложение не стартует и выводит перечень ошибок. Секреты в сообщениях об ошибках не выводятся.

В `NODE_ENV=production` `WEB_ORIGIN` не может содержать не-local `http://` origin: это защищает HTTPS-ссылки в письмах и redirect-ы. Для localhost/127.0.0.1/::1 HTTP допускается в локальной среде и Docker. Подробнее — [Email-сервис и шаблоны](email.md) и [Доставляемость писем](../operations/email-deliverability.md).

## 2. Единый формат ошибок

Все HTTP-ошибки возвращаются в формате Problem Details:

```json
{
  "type": "https://authority.local/problems/validation-error",
  "title": "Bad Request",
  "status": 400,
  "detail": "Request validation failed",
  "code": "VALIDATION_ERROR",
  "requestId": "8e2d7d64-...",
  "errors": ["name must be a string"]
}
```

- `Content-Type: application/problem+json`.
- Для 5xx внутренние детали и stack trace в ответ не попадают.
- Неизвестные ошибки маппятся в `INTERNAL_SERVER_ERROR`.
- Для validation-ошибок добавляется массив `errors`.

Реализация: `apps/api/src/common/errors`.

## 3. Request ID

Каждый запрос получает `requestId`:

- если клиент передал корректный `x-request-id`, значение сохраняется;
- иначе генерируется UUID;
- значение возвращается в заголовке `x-request-id` и в теле ошибки;
- значение присутствует в структурированных логах запроса.

Допустимый входящий идентификатор: `8–128` символов из `A-Z`, `a-z`, `0-9`, `.`, `_`, `-`.

## 4. Логирование

Используется `nestjs-pino` и `pino-http`.

- В development — человекочитаемый `pino-pretty`.
- В остальных окружениях — JSON.
- Уровень задаётся через `LOG_LEVEL`.
- В логах есть `requestId`.
- Health-check запросы исключены из автоматического access-логирования.
- Реализовано редактирование чувствительных полей: `authorization`, `cookie`, пароли, токены, API-ключи и секреты.
- Для 4xx используется уровень `warn`, для 5xx — `error`.

## 5. Health-check

| Endpoint | Назначение |
| --- | --- |
| `GET /api/v1/health/live` | Проверяет, что процесс API жив. Не обращается к зависимостям |
| `GET /api/v1/health/ready` | Проверяет PostgreSQL, Redis, Elasticsearch и S3 |

`ready` возвращает `200`, если все зависимости доступны, и `503`, если хотя бы одна недоступна. Форма ответа — стандартная для Terminus.

Проверки:

- PostgreSQL: `SELECT 1`;
- Redis: `PING`;
- Elasticsearch: `_cluster/health`, статус `red` считается недоступностью;
- S3: `HeadBucket` для бакета из `S3_BUCKET`.

Клиенты создаются один раз в `InfrastructureModule` и закрываются при остановке приложения.

## 6. Валидация DTO

Глобальный `ValidationPipe` настроен так:

- `whitelist: true`;
- `forbidNonWhitelisted: true`;
- `transform: true`;
- неявное преобразование типов включено;
- ошибки валидации не содержат объект запроса и значения полей.

Любой новый endpoint с DTO автоматически проходит эту проверку.

## 6.1. Потоковые загрузки файлов

Вложения не буферизуются в памяти API: `FileInterceptor` использует `createTempUploadStorage()` (`files/temp-upload.storage.ts`), который пишет multipart-поток в `os.tmpdir()/authority-uploads`. `validateUploadedFile` потоково считает SHA-256, проверяет сигнатуру/UTF-8 и передаёт `Readable` в S3 `PutObjectCommand` с `ContentLength`. Временный файл удаляется в `finally` сервиса, а при aborted/limit-запросе — через `_removeFile` хранилища (`H-04a`). Для production-контейнеров нужен доступный для записи временный каталог (стандартный `/tmp`).

## 7. Sentry

Sentry инициализируется в `apps/api/src/instrument.ts` до запуска NestJS.

- Если `SENTRY_DSN` пуст, Sentry не инициализируется.
- Отправляются только серверные ошибки (5xx).
- `dataCollection` отключает сбор user info, cookies, тел запросов, заголовков и query-параметров.
- `beforeSend` дополнительно очищает request, extra, contexts, tags и breadcrumbs от чувствительных ключей.
- `requestId` добавляется в теги события.

## 8. Graceful shutdown

`ClientsLifecycleService` реализует `OnApplicationShutdown` и закрывает:

- pool PostgreSQL;
- соединение Redis;
- клиент Elasticsearch;
- S3-клиент.

NestJS также включает shutdown hooks. Ошибки закрытия логируются и не мешают завершению процесса.

## 9. Тесты

Инфраструктура тестов:

- Vitest;
- SWC для декораторов и `emitDecoratorMetadata`;
- Supertest для HTTP-сценариев;
- `@nestjs/testing` для e2e.

Покрыты:

- валидация env;
- маппинг Problem Details;
- request ID;
- редактирование данных Sentry;
- e2e: health live, 404, validation errors;
- интеграционный тест миграций и планов запросов на чистой БД (`test:db`).

Команды:

```bash
pnpm --filter @authority/api test
pnpm --filter @authority/api typecheck
pnpm --filter @authority/api build
```

## 10. База данных

- Схема описана в `apps/api/src/database/schema.ts`.
- Миграции лежат в `apps/api/drizzle`.
- Drizzle-клиент доступен через токен `DRIZZLE` из `InfrastructureModule`.
- Команды: `db:generate`, `db:migrate`, `test:db`.
- Подробности, ER-диаграмма и стратегия отката — в [модели данных](../database/schema.md).

## 11. OpenAPI и документация

- Контракт: `apps/api/openapi/authority.openapi.yaml` (OpenAPI 3.1).
- Swagger UI: `/api/docs`.
- JSON-документ: `/api/docs-json`.
- Проверка: `pnpm openapi:validate`.
- Соглашения: [api-conventions.md](api-conventions.md).
- Операции этапа 1 отмечены `x-authority-implementation-status: planned`; реализованные — `implemented`.

## 12. Текущие ограничения

- Аутентификация и бизнес-модули ещё отсутствуют.
- Health-check не кешируется и выполняет реальные запросы к зависимостям при каждом обращении.
- Sentry-интеграция проверяется на уровне конфигурации и redaction; реальная отправка требует DSN.
