# Статус реализации

Актуально на **23.12.2026**.

## 1. Текущий этап

Начат **этап 1 «MVP»** по [issues.md](../issues.md): реализованы `ACC-01`–`ACC-04`.

Из этапа 0 частично остаются `INF-03` (внешний stage), `DES-01` (дизайн-система) и настройка GitHub (`INF-01`).

Текущая рабочая ветка: `dev`.

## 2. Состояние задач этапа 0

| Задача | Статус | Комментарий |
| --- | --- | --- |
| `INF-01` Каркас монорепозитория и приложений | Реализовано, требуется завершить настройку GitHub | Созданы apps/api, apps/web, packages/shared, скрипты, линтеры, хуки, документация. Коммит `f91034f` создан. Правила ветвления описаны, но защита ветки на GitHub ещё не включена |
| `INF-02` Локальная среда Docker Compose | Реализовано локально | Поднимаются PostgreSQL 16, Redis 7, Elasticsearch 8.15.3, S3-совместимое хранилище Silo, Mailpit и ClamAV. Все сервисы проходят health-check. Тестовый стенд и CI ещё не настроены |
| `INF-03` CI/CD и stage | Частично | GitHub Actions запускает проверки, queue/DB tests, OpenAPI, build и сборку Docker-образов с публикацией в GHCR при push. Локальный full-stack поднимается через `pnpm stack:up`, HTTPS-профиль Caddy — через `pnpm stage:up`. Внешний stage-сервер и деплой требуют выбранной площадки и доступов |
| `INF-04` Backend-каркас | Реализовано | Добавлены Zod-валидация env, Problem Details, request ID, pino-логи, health/ready с PostgreSQL, Redis, Elasticsearch и S3, Sentry с redaction, глобальная валидация DTO и graceful shutdown. Покрыто 60 unit/e2e/OpenAPI-тестами, 5 интеграционными тестами БД и 5 тестами очередей |
| `INF-05` BullMQ | Реализовано | Созданы системная очередь и DLQ, отдельный worker-процесс, retries с backoff, дедупликация по job id, перенос в DLQ, метрики и логи. Интеграционные тесты проверяют success, retry, DLQ и рестарт worker |
| `ARC-01` Модель данных PostgreSQL | Реализовано для MVP | Созданы 13 таблиц ядра MVP, enum-типы, индексы, check-ограничения, FK и outbox. Миграция применяется Drizzle Kit. Интеграционный тест поднимает чистую БД и проверяет схему и планы запросов. Будущие таблицы комнат, ИИ, шаблонов и аналитики добавляются отдельными миграциями |
| `ARC-02` OpenAPI и соглашения API | Реализовано, кроме публикации на stage | OpenAPI 3.1 контракт этапа 1, Swagger UI `/api/docs`, JSON `/api/docs-json`, соглашения API, валидация спецификации и CI-проверка. Публикация на stage появится после `INF-03` |
| `DES-01` Дизайн-система и макеты | Запланировано | Подготовлена только базовая стартовая страница, не дизайн-система |
| `SEC-01` Базовый security-контур | Реализовано, кроме внешнего stage | Helmet, CSP без небезопасных скриптов, HSTS, Permissions-Policy, CORS allowlist, лимит тела 1 MB, CSRF double-submit, безопасные атрибуты cookie, отключён X-Powered-By. HTTPS и HTTP→HTTPS проверены через Caddy-профиль локально; реальный домен и этап stage ещё не настроены |

### 2.1. Этап 1

| Задача | Статус | Комментарий |
| --- | --- | --- |
| `ACC-01` Регистрация и подтверждение email | Реализовано | API регистрации, verify и resend, Argon2id, хешированные одноразовые токены, письма через SMTP, Redis rate limit, SPA-страницы и e2e-тесты |
| `ACC-02` Вход, сессии и refresh-токены | Реализовано | JWT access до 15 минут, refresh-cookie, хеши refreshed-сессий, ротация с reuse detection, logout/logout-all, guard со статусом пользователя, `GET /me`, страницы входа/профиля и auto-refresh в SPA |
| `ACC-03` Восстановление пароля | Реализовано | Forgot/reset endpoints, одноразовые хешированные токены с TTL, отправка писем, отзыв всех сессий после сброса, rate limit, страницы forgot/reset и e2e-тесты |
| `ACC-04` Профиль и настройки | Реализовано | PATCH `/me`, должность/стек/тема, загрузка и выдача аватара через S3, смена пароля с отзывом других сессий, разделы профиля и светлая тема в SPA |

## 3. Что уже есть в репозитории

### 3.1. Приложения

- `apps/api` — NestJS-приложение с глобальным префиксом `/api/v1`, health endpoints, регистрацией, входом и сессиями, валидацией конфигурации и DTO, Problem Details, request ID, structured logs и Sentry;
- `apps/web` — React + Vite SPA с маршрутами `/`, `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`, `/me`, профилем/темой/аватаром, авторизацией и проверкой статуса API;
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
- вход, сессии и refresh;
- восстановление пароля;
- профиль, тема и аватар;
- Docker-развёртывание;
- структура репозитория;
- соглашения разработки;
- архитектурный обзор;
- ADR-0001–ADR-0014;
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
| `POST` | `/api/v1/auth/login` | Вход и выдача сессии |
| `POST` | `/api/v1/auth/refresh` | Ротация refresh-токена |
| `POST` | `/api/v1/auth/logout` | Выход из текущей сессии |
| `POST` | `/api/v1/auth/logout-all` | Выход со всех устройств |
| `POST` | `/api/v1/auth/password/forgot` | Запрос письма для сброса пароля |
| `POST` | `/api/v1/auth/password/reset` | Установка нового пароля |
| `POST` | `/api/v1/auth/password/change` | Смена пароля из профиля |
| `GET` | `/api/v1/me` | Текущий пользователь |
| `PATCH` | `/api/v1/me` | Обновление профиля и темы |
| `POST` | `/api/v1/me/avatar` | Загрузка аватара |
| `GET` | `/api/v1/avatars/{userId}` | Публичная выдача аватара |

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
- Реализованы регистрация, вход, сессии, восстановление пароля и профиль; роли, записи и остальные доменные сущности ещё не реализованы.
- OpenAPI-контракт описывает операции этапа 1; реализованы health, `ACC-01`–`ACC-04` и `GET /me`, остальные операции пока `planned`.
- Login rate limiting и общий антибрутфорс остаются на `SEC-02`; очистка просроченных refresh-сессий и reset-токенов пока не автоматизирована.
- Письма подтверждения и сброса пароля отправляются напрямую через SMTP; rate limit reset привязан к IP.
- Аватар проверяется по MIME-типу и размеру (2 MB), но не по сигнатуре и без антивируса; файл публично доступен по user id. Полная защита файлов относится к `SEC-03`.
- Уведомления в профиле — заглушка до `NTF-03`; браузерные UI-автотесты пока не добавлены.
- Sentry-отправка не проверялась с реальным DSN; проверены конфигурация и redaction.
- Внешний stage-стенд и деплой ещё не настроены; HTTPS-профиль проверен локально.
- Локальный full-stack профиль `app` собирает и запускает API, worker, web и migrate; runtime-образ API пока содержит dev-зависимости.
- Очереди содержат системную задачу `system.echo` и DLQ; обработчики outbox, поиска, email и файлов ещё не подключены.
- Письмо подтверждения при `ACC-01` отправляется напрямую через SMTP; при сбое SMTP пользователь создаётся, письмо можно запросить повторно.
- Bull Board и Prometheus-экспорт метрик очередей не реализованы.
- В локальном `.env` порты PostgreSQL и Redis переопределены на 55432 и 56379 из-за занятых стандартных портов; эти значения не коммитятся.
- Защита основной ветки на GitHub не включена.
- `apps/web` содержит стартовую страницу, вход/регистрацию, подтверждение email и минимальный профиль; остальные MVP-экраны ещё не реализованы.

## 7. Следующие шаги

1. Реализовать `SEC-02`: общий rate limiting, login rate limiting и антибрутфорс.
2. Реализовать `KB-01`: модель записей и API CRUD.
3. Реализовать `ACC-05` после появления записей.
4. Закрыть оставшийся пункт `INF-01`: включить защиту основной ветки и правила ревью в GitHub.
5. Согласовать площадку stage и завершить `INF-03`: сервер, HTTPS, секреты и деплой образов.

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
| NestJS JWT | `12.0.6` |
| Node Argon2 | `2.2.2` |
| Nodemailer | `11.1.0` |
| React | `19.3.1` |
| React Router | `7.18.8` |
| Vite | `8.4.5` |
| ESLint | `10.17.0` |
| Prettier | `3.10.3` |
| Vitest | `5.1.2` |

Точные диапазоны версий находятся в `package.json` соответствующих пакетов и в `pnpm-lock.yaml`.
