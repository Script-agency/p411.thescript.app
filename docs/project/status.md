# Статус реализации

Актуально на **23.12.2026**.

## 1. Текущий этап

Начат **этап 1 «MVP»** по [issues.md](../issues.md): реализован `ACC-01`.

Из этапа 0 частично остаются `INF-03` (внешний stage), `DES-01` (дизайн-система) и настройка GitHub (`INF-01`).

Текущая рабочая ветка: `dev`.

## 2. Состояние задач этапа 0

| Задача | Статус | Комментарий |
| --- | --- | --- |
| `INF-01` Каркас монорепозитория и приложений | Реализовано, требуется завершить настройку GitHub | Созданы apps/api, apps/web, packages/shared, скрипты, линтеры, хуки, документация. Коммит `f91034f` создан. Правила ветвления описаны, но защита ветки на GitHub ещё не включена |
| `INF-02` Локальная среда Docker Compose | Реализовано локально | Поднимаются PostgreSQL 16, Redis 7, Elasticsearch 8.15.3, S3-совместимое хранилище Silo, Mailpit и ClamAV. Все сервисы проходят health-check. Тестовый стенд и CI ещё не настроены |
| `INF-03` CI/CD и stage | Частично | GitHub Actions запускает проверки, queue/DB tests, OpenAPI, build и сборку Docker-образов с публикацией в GHCR при push. Локальный full-stack поднимается через `pnpm stack:up`, HTTPS-профиль Caddy — через `pnpm stage:up`. Внешний stage-сервер и деплой требуют выбранной площадки и доступов |
| `INF-04` Backend-каркас | Реализовано | Добавлены Zod-валидация env, Problem Details, request ID, pino-логи, health/ready с PostgreSQL, Redis, Elasticsearch и S3, Sentry с redaction, глобальная валидация DTO и graceful shutdown. Покрыто 42 unit/e2e/OpenAPI-тестами, 5 интеграционными тестами БД и 5 тестами очередей |
| `INF-05` BullMQ | Реализовано | Созданы системная очередь и DLQ, отдельный worker-процесс, retries с backoff, дедупликация по job id, перенос в DLQ, метрики и логи. Интеграционные тесты проверяют success, retry, DLQ и рестарт worker |
| `ARC-01` Модель данных PostgreSQL | Реализовано для MVP | Созданы 13 таблиц ядра MVP, enum-типы, индексы, check-ограничения, FK и outbox. Миграция применяется Drizzle Kit. Интеграционный тест поднимает чистую БД и проверяет схему и планы запросов. Будущие таблицы комнат, ИИ, шаблонов и аналитики добавляются отдельными миграциями |
| `ARC-02` OpenAPI и соглашения API | Реализовано, кроме публикации на stage | OpenAPI 3.1 контракт этапа 1, Swagger UI `/api/docs`, JSON `/api/docs-json`, соглашения API, валидация спецификации и CI-проверка. Публикация на stage появится после `INF-03` |
| `DES-01` Дизайн-система и макеты | Запланировано | Подготовлена только базовая стартовая страница, не дизайн-система |
| `SEC-01` Базовый security-контур | Реализовано, кроме внешнего stage | Helmet, CSP без небезопасных скриптов, HSTS, Permissions-Policy, CORS allowlist, лимит тела 1 MB, CSRF double-submit, безопасные атрибуты cookie, отключён X-Powered-By. HTTPS и HTTP→HTTPS проверены через Caddy-профиль локально; реальный домен и этап stage ещё не настроены |

### 2.1. Этап 1

| Задача | Статус | Комментарий |
| --- | --- | --- |
| `ACC-01` Регистрация и подтверждение email | Реализовано | API регистрации, verify и resend, Argon2id, хешированные одноразовые токены, письма через SMTP, Redis rate limit, SPA-страницы и e2e-тесты. Вход и сессии появятся в `ACC-02` |

## 3. Что уже есть в репозитории

### 3.1. Приложения

- `apps/api` — NestJS-приложение с глобальным префиксом `/api/v1`, health endpoints, регистрацией и подтверждением email, валидацией конфигурации и DTO, Problem Details, request ID, structured logs и Sentry;
- `apps/web` — React + Vite SPA с маршрутами `/`, `/register`, `/verify-email` и проверкой статуса API;
- `packages/shared` — общие константы, тип health-ответа и тест shared-пакета.

### 3.2. Инженерные инструменты

- pnpm workspaces;
- TypeScript strict;
- ESLint;
- Prettier;
- Vitest;
- Husky;
- lint-staged;
- Commitlint;
- шаблон pull request;
- настройки VS Code;
- `.env.example`;
- Docker Compose для локальных зависимостей.

### 3.3. Документация

- индекс документации;
- быстрый старт;
- локальная инфраструктура;
- backend foundation;
- модель данных PostgreSQL;
- соглашения REST API;
- фоновые задачи BullMQ;
- регистрация и подтверждение email;
- Docker-развёртывание;
- структура репозитория;
- соглашения разработки;
- архитектурный обзор;
- ADR-0001–ADR-0011;
- security baseline;
- этот статус реализации.

## 4. Текущие endpoints

| Метод | Путь | Назначение |
| --- | --- | --- |
| `GET` | `/api/v1/health/live` | Проверка, что API запущен |
| `GET` | `/api/v1/health/ready` | Проверка PostgreSQL, Redis, Elasticsearch и S3; 503 при недоступной зависимости |
| `POST` | `/api/v1/auth/register` | Регистрация по email и паролю |
| `POST` | `/api/v1/auth/email/verify` | Подтверждение email одноразовым токеном |
| `POST` | `/api/v1/auth/email/resend` | Повторная отправка письма |

## 5. Проверенные команды

На текущем состоянии репозитория успешно выполнялись:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm format:check
pnpm dev
pnpm infra:up
pnpm --filter @authority/api test
pnpm --filter @authority/api test:db
pnpm --filter @authority/api db:migrate
pnpm openapi:validate
pnpm test:queues
pnpm worker:dev
pnpm stack:up
pnpm stage:up
```

При проверке `pnpm dev`:

- API ответил `200` на `GET /api/v1/health/live`;
- SPA открылась на `http://localhost:5173/`.

При проверке `pnpm infra:up`:

- все шесть контейнеров перешли в статус `healthy`;
- PostgreSQL 16.16 запущен, расширения `citext` и `pgcrypto` созданы;
- Redis отвечает `PONG`;
- Elasticsearch имеет статус кластера `green`;
- S3-бакет `authority` создан и имеет доступ `private`;
- тестовое письмо появилось в Mailpit;
- ClamAV обнаружил тестовый файл EICAR.

## 6. Известные ограничения

- API загружает корневой `.env` и валидирует конфигурацию; `health/ready` проверяет PostgreSQL, Redis, Elasticsearch и S3.
- Схема MVP и Drizzle-клиент готовы; из доменных endpoints реализована регистрация и подтверждение email.
- Таблицы комнат, ИИ, шаблонов, архивов, жалоб и уведомлений появятся на будущих этапах.
- Нет входа, сессий, ролей и остальных доменных сущностей; неподтверждённый email не должен получать доступ после `ACC-02`.
- OpenAPI-контракт описывает операции этапа 1; реализованы health и `ACC-01`, остальные операции пока `planned`.
- Sentry-отправка не проверялась с реальным DSN; проверены конфигурация и redaction.
- Внешний stage-стенд и деплой ещё не настроены; HTTPS-профиль проверен локально.
- Локальный full-stack профиль `app` собирает и запускает API, worker, web и migrate; runtime-образ API пока содержит dev-зависимости.
- Очереди содержат системную задачу `system.echo` и DLQ; обработчики outbox, поиска, email и файлов ещё не подключены.
- Письмо подтверждения при `ACC-01` отправляется напрямую через SMTP; при сбое SMTP пользователь создаётся, письмо можно запросить повторно.
- Bull Board и Prometheus-экспорт метрик очередей не реализованы.
- В локальном `.env` порты PostgreSQL и Redis переопределены на 55432 и 56379 из-за занятых стандартных портов; эти значения не коммитятся.
- Защита основной ветки на GitHub не включена.
- `apps/web` содержит только стартовую страницу и auth-страницы; остальные MVP-экраны ещё не реализованы.

## 7. Следующие шаги

1. Реализовать `ACC-02`: вход, access/refresh-сессии, ротацию refresh и выход, с запретом входа для неподтверждённого email.
2. Реализовать `SEC-02`: общий rate limiting и антибрутфорс.
3. Закрыть оставшийся пункт `INF-01`: включить защиту основной ветки и правила ревью в GitHub.
4. Согласовать площадку stage и завершить `INF-03`: сервер, HTTPS, секреты и деплой образов.
5. Перейти к `KB-01` и следующим задачам базы знаний; email-уведомления можно перевести на очередь позже.

## 8. Версии инструментов

| Инструмент | Версия |
| --- | --- |
| Node.js | `>=20` |
| pnpm | `10.34.10` |
| TypeScript | `5.9.3` |
| NestJS | `12.7.6` |
| Sentry NestJS | `11.29.0` |
| Drizzle ORM | `0.45.4` |
| Drizzle Kit | `0.31.11` |
| BullMQ | `6.9.1` |
| NestJS BullMQ | `12.1.0` |
| Node Argon2 | `2.2.2` |
| Nodemailer | `11.1.0` |
| React | `19.3.1` |
| React Router | `7.18.8` |
| Vite | `8.4.5` |
| ESLint | `10.17.0` |
| Prettier | `3.10.3` |
| Vitest | `5.1.2` |

Точные диапазоны версий находятся в `package.json` соответствующих пакетов и в `pnpm-lock.yaml`.
