# Статус реализации

Актуально на **23.12.2026**.

## 1. Текущий этап

Идёт **этап 0 «Фундамент и подготовка»** по [issues.md](../issues.md).

Текущая рабочая ветка: `dev`.

## 2. Состояние задач этапа 0

| Задача | Статус | Комментарий |
| --- | --- | --- |
| `INF-01` Каркас монорепозитория и приложений | Реализовано, требуется завершить настройку GitHub | Созданы apps/api, apps/web, packages/shared, скрипты, линтеры, хуки, документация. Коммит `f91034f` создан. Правила ветвления описаны, но защита ветки на GitHub ещё не включена |
| `INF-02` Локальная среда Docker Compose | Реализовано локально | Поднимаются PostgreSQL 16, Redis 7, Elasticsearch 8.15.3, S3-совместимое хранилище Silo, Mailpit и ClamAV. Все сервисы проходят health-check. Тестовый стенд и CI ещё не настроены |
| `INF-03` CI/CD и stage | Частично | GitHub Actions запускает проверки, queue/DB tests, OpenAPI, build и сборку Docker-образов с публикацией в GHCR при push. Локальный full-stack поднимается через `pnpm stack:up`, HTTPS-профиль Caddy — через `pnpm stage:up`. Внешний stage-сервер и деплой требуют выбранной площадки и доступов |
| `INF-04` Backend-каркас | Реализовано | Добавлены Zod-валидация env, Problem Details, request ID, pino-логи, health/ready с PostgreSQL, Redis, Elasticsearch и S3, Sentry с redaction, глобальная валидация DTO и graceful shutdown. Покрыто 34 unit/e2e/OpenAPI-тестами, 5 интеграционными тестами БД и 5 тестами очередей |
| `INF-05` BullMQ | Реализовано | Созданы системная очередь и DLQ, отдельный worker-процесс, retries с backoff, дедупликация по job id, перенос в DLQ, метрики и логи. Интеграционные тесты проверяют success, retry, DLQ и рестарт worker |
| `ARC-01` Модель данных PostgreSQL | Реализовано для MVP | Созданы 13 таблиц ядра MVP, enum-типы, индексы, check-ограничения, FK и outbox. Миграция применяется Drizzle Kit. Интеграционный тест поднимает чистую БД и проверяет схему и планы запросов. Будущие таблицы комнат, ИИ, шаблонов и аналитики добавляются отдельными миграциями |
| `ARC-02` OpenAPI и соглашения API | Реализовано, кроме публикации на stage | OpenAPI 3.1 контракт этапа 1, Swagger UI `/api/docs`, JSON `/api/docs-json`, соглашения API, валидация спецификации и CI-проверка. Публикация на stage появится после `INF-03` |
| `DES-01` Дизайн-система и макеты | Запланировано | Подготовлена только базовая стартовая страница, не дизайн-система |
| `SEC-01` Базовый security-контур | Реализовано, кроме внешнего stage | Helmet, CSP без небезопасных скриптов, HSTS, Permissions-Policy, CORS allowlist, лимит тела 1 MB, CSRF double-submit, безопасные атрибуты cookie, отключён X-Powered-By. HTTPS и HTTP→HTTPS проверены через Caddy-профиль локально; реальный домен и этап stage ещё не настроены |

## 3. Что уже есть в репозитории

### 3.1. Приложения

- `apps/api` — NestJS-приложение с глобальным префиксом `/api/v1`, health endpoints, валидацией конфигурации и DTO, Problem Details, request ID, structured logs и Sentry;
- `apps/web` — React + Vite SPA со стартовой страницей и проверкой статуса API;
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
- Docker-развёртывание;
- структура репозитория;
- соглашения разработки;
- архитектурный обзор;
- ADR-0001–ADR-0010;
- security baseline;
- этот статус реализации.

## 4. Текущие endpoints

| Метод | Путь | Назначение |
| --- | --- | --- |
| `GET` | `/api/v1/health/live` | Проверка, что API запущен |
| `GET` | `/api/v1/health/ready` | Проверка PostgreSQL, Redis, Elasticsearch и S3; 503 при недоступной зависимости |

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
- Схема MVP и Drizzle-клиент готовы, но доменные endpoints и репозитории ещё не реализованы.
- Таблицы комнат, ИИ, шаблонов, архивов, жалоб и уведомлений появятся на будущих этапах.
- Нет аутентификации, ролей и доменных сущностей.
- OpenAPI-контракт описывает операции этапа 1 со статусом `planned`; реализованы пока только health endpoints.
- Sentry-отправка не проверялась с реальным DSN; проверены конфигурация и redaction.
- Stage-стенд, HTTPS и деплой документации ещё не настроены.
- Локальный full-stack профиль `app` собирает и запускает API, worker, web и migrate; runtime-образ API пока содержит dev-зависимости.
- Очереди содержат только системную задачу `system.echo` и DLQ; обработчики outbox, поиска, email и файлов ещё не подключены.
- Bull Board и Prometheus-экспорт метрик очередей не реализованы.
- В локальном `.env` порты PostgreSQL и Redis переопределены на 55432 и 56379 из-за занятых стандартных портов; эти значения не коммитятся.
- Нет CI/CD и stage-стенда.
- Защита основной ветки на GitHub не включена.
- Нет production-конфигурации security-заголовков и CSP.
- `apps/web` пока не содержит MVP-экранов, кроме стартовой страницы.

## 7. Следующие шаги

1. Закрыть оставшийся пункт `INF-01`: включить защиту основной ветки и правила ревью в GitHub.
2. Согласовать площадку stage и завершить `INF-03`: сервер, HTTPS, секреты и деплой образов.
3. Начать этап 1: аккаунты, записи, категории, теги, поиск и комментарии по зафиксированному OpenAPI-контракту.
4. Подключить реальные обработчики фоновых задач к модулям поиска, email, файлов и outbox.
5. После появления stage-площадки добавить внешние проверки securityheaders/ZAP и DNS/TLS.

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
| React | `19.3.1` |
| Vite | `8.4.5` |
| ESLint | `10.17.0` |
| Prettier | `3.10.3` |
| Vitest | `5.1.2` |

Точные диапазоны версий находятся в `package.json` соответствующих пакетов и в `pnpm-lock.yaml`.
