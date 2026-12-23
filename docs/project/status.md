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
| `INF-03` CI/CD и stage | Запланировано | CI-пайплайн и stage-стенд отсутствуют |
| `INF-04` Backend-каркас | Реализовано | Добавлены Zod-валидация env, Problem Details, request ID, pino-логи, health/ready с PostgreSQL, Redis, Elasticsearch и S3, Sentry с redaction, глобальная валидация DTO и graceful shutdown. Покрыто 21 тестом |
| `INF-05` BullMQ | Запланировано | Очереди и worker-процесс отсутствуют |
| `ARC-01` Модель данных PostgreSQL | Запланировано | Миграции и схема БД отсутствуют |
| `ARC-02` OpenAPI и соглашения API | Запланировано | OpenAPI-спецификация ещё не создана |
| `DES-01` Дизайн-система и макеты | Запланировано | Подготовлена только базовая стартовая страница, не дизайн-система |
| `SEC-01` Базовый security-контур | Запланировано | Реализован только CORS allowlist; TLS, CSP, CSRF и security-заголовки ещё не настроены |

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
- структура репозитория;
- соглашения разработки;
- архитектурный обзор;
- ADR-0001–ADR-0005;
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
- Инфраструктура используется только для health-check; доменные репозитории и worker ещё не подключены.
- Нет аутентификации, ролей и доменных сущностей.
- OpenAPI/Swagger ещё не подключены.
- Sentry-отправка не проверялась с реальным DSN; проверены конфигурация и redaction.
- В локальном `.env` порты PostgreSQL и Redis переопределены на 55432 и 56379 из-за занятых стандартных портов; эти значения не коммитятся.
- Нет CI/CD и stage-стенда.
- Защита основной ветки на GitHub не включена.
- Нет production-конфигурации security-заголовков и CSP.
- `apps/web` пока не содержит MVP-экранов, кроме стартовой страницы.

## 7. Следующие шаги

1. Закрыть оставшийся пункт `INF-01`: включить защиту основной ветки и правила ревью в GitHub.
2. Перейти к `ARC-01` и `ARC-02`: схема БД, миграции, OpenAPI.
3. Реализовать `INF-05`: BullMQ и worker-процесс.
4. Настроить `INF-03`: CI/CD и stage-стенд.
5. Реализовать `SEC-01`: базовый security-контур.

## 8. Версии инструментов

| Инструмент | Версия |
| --- | --- |
| Node.js | `>=20` |
| pnpm | `10.34.10` |
| TypeScript | `5.9.3` |
| NestJS | `12.7.6` |
| Sentry NestJS | `11.29.0` |
| React | `19.3.1` |
| Vite | `8.4.5` |
| ESLint | `10.17.0` |
| Prettier | `3.10.3` |
| Vitest | `5.1.2` |

Точные диапазоны версий находятся в `package.json` соответствующих пакетов и в `pnpm-lock.yaml`.
