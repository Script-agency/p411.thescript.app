# Быстрый старт

Актуально на **28.12.2026**.

## 1. Требования

- Node.js 20 или новее (CI и Docker-образы используют Node.js 22);
- pnpm 10 или новее;
- Git;
- Docker Desktop или Docker Engine с Compose v2 — для PostgreSQL, Redis, Elasticsearch, S3-совместимого хранилища, Mailpit и ClamAV.

Проверка версий:

```bash
node --version
pnpm --version
```

Проект зафиксирован на:

- Node.js `>=20` (CI и Docker-образы — Node.js 22);
- pnpm `10.34.10` в поле `packageManager`.

## 2. Установка зависимостей

Из корня репозитория:

```bash
corepack enable
pnpm install
```

Если pnpm уже установлен глобально, команда `corepack enable` не обязательна.

## 3. Настройка переменных окружения

Шаблон находится в [`/.env.example`](../../.env.example).

| Переменная | Назначение | Значение по умолчанию |
| --- | --- | --- |
| `API_PORT` | Порт API | `3000` |
| `WEB_ORIGIN` | Разрешённый origin SPA для CORS; можно указать несколько через запятую | `http://localhost:5173` |
| `VITE_API_URL` | Базовый URL API для SPA | `http://localhost:3000/api/v1` |
| `LOG_LEVEL` | Уровень логов pino | `info` |
| `SENTRY_DSN` | DSN Sentry; пустое значение отключает Sentry | — |
| `SENTRY_ENVIRONMENT` | Окружение события Sentry | `development` |
| `SENTRY_TRACES_SAMPLE_RATE` | Доля трассировок Sentry | `0.1` |

Docker Compose и API автоматически читают корневой `.env`. Переменные окружения процесса имеют приоритет над значениями из файла. API проверяет конфигурацию при старте и не запускается при отсутствии обязательных переменных.

Пример для PowerShell:

```powershell
$env:API_PORT = "3000"
$env:WEB_ORIGIN = "http://localhost:5173"
```

## 4. Запуск разработки

Сначала поднимите локальные зависимости:

```bash
pnpm infra:up
```

Примените миграции базы данных:

```bash
pnpm --filter @authority/api db:migrate
```

Затем запустите приложения:

```bash
pnpm dev
```

Для фоновых задач в отдельном терминале запустите worker:

```bash
pnpm worker:dev
```

Регистрация доступна на `http://localhost:5173/register`, вход — на `http://localhost:5173/login`. Письма подтверждения в локальной среде попадают в Mailpit: `http://localhost:8025`. Письма отправляются через очередь, поэтому для их получения worker должен быть запущен; API только создаёт задачу и запись журнала доставки.

Команда `pnpm dev`:

1. собирает `packages/shared`;
2. запускает API в watch-режиме;
3. запускает Vite-сервер SPA.

После запуска:

- SPA: http://localhost:5173
- API: http://localhost:3000/api/v1
- health-check: http://localhost:3000/api/v1/health/live
- readiness-check: http://localhost:3000/api/v1/health/ready
- Swagger UI: http://localhost:3000/api/docs
- OpenAPI JSON: http://localhost:3000/api/docs-json
- Elasticsearch: http://localhost:9200
- S3 Console: http://localhost:9001
- Mailpit: http://localhost:8025

Подробно о сервисах, портах, томах и проверках — в [документе о локальной инфраструктуре](infrastructure.md).

### Полный стек в Docker

Если нужно поднять API, worker, SPA и миграции в контейнерах:

```bash
pnpm stack:up
```

SPA будет доступна на `http://localhost:8080` (порт можно переопределить через `WEB_PORT`), Swagger UI — на `http://localhost:8080/api/docs`. Перед запуском остановите локальный `pnpm dev`, если он занимает порт `3000`. Подробности — в [Docker-развёртывании](../operations/docker.md).

## 5. Основные команды

| Команда | Действие |
| --- | --- |
| `pnpm dev` | Запуск API и SPA |
| `pnpm build` | Сборка всех пакетов |
| `pnpm lint` | ESLint по репозиторию |
| `pnpm typecheck` | Проверка типов |
| `pnpm test` | Vitest |
| `pnpm format` | Форматирование Prettier |
| `pnpm format:check` | Проверка форматирования |
| `pnpm hooks:install` | Подключение Husky-хуков |
| `pnpm infra:up` | Поднять локальную инфраструктуру |
| `pnpm infra:down` | Остановить инфраструктуру, сохранив данные |
| `pnpm infra:logs` | Логи инфраструктуры |
| `pnpm infra:ps` | Статус контейнеров |
| `pnpm infra:reset` | Удалить контейнеры и тома |
| `pnpm --filter @authority/api db:migrate` | Применить миграции БД |
| `pnpm --filter @authority/api db:generate` | Сгенерировать миграцию по схеме |
| `pnpm search:ensure` | Создать/проверить шаблон, индекс `entries_v1` и алиас `entries` |
| `pnpm --filter @authority/api test:db` | Проверить миграции на чистой БД |
| `pnpm openapi:validate` | Проверить OpenAPI-спецификацию |
| `pnpm ux:audit` | Проверить viewport, меню, skip-link и темы в браузерах (Playwright) |
| `pnpm a11y:audit` | Проверить доступность страниц: встроенные DOM-проверки и axe-core при наличии |
| `pnpm test:e2e` | Запустить E2E-сценарии MVP (Playwright или встроенный CDP fallback) |
| `pnpm worker:dev` | Запустить worker в watch-режиме |
| `pnpm worker:start` | Запустить собранный worker |
| `pnpm test:queues` | Проверить очереди, retry, DLQ и рестарт worker |
| `pnpm stack:up` | Собрать и поднять полный Docker-стек |
| `pnpm stack:ps` | Статус контейнеров профиля `app` |
| `pnpm stack:logs` | Логи приложений и инфраструктуры |
| `pnpm stack:down` | Остановить полный стек |
| `pnpm stage:up` | Поднять стек с Caddy HTTPS |
| `pnpm stage:down` | Остановить стек с Caddy |
| `pnpm --filter @authority/api start` | Запуск собранного API |
| `pnpm --filter @authority/web preview` | Предпросмотр собранного SPA |

Для `pnpm ux:audit` нужен `playwright-core` и установленные браузеры; в офлайн-окружении путь передаётся через `PLAYWRIGHT_CORE_PATH`. Подробности и матрица браузеров — в [ui.md](ui.md).

Для `pnpm a11y:audit` нужен `playwright-core` (`PLAYWRIGHT_CORE_PATH`) и при желании `axe-core` (`AXE_CORE_PATH`); без axe-core скрипт выполняет встроенные DOM-проверки доступности. Переменные `A11Y_BASE_URL`, `A11Y_PATHS`, `A11Y_EMAIL`/`A11Y_PASSWORD`, `A11Y_ADMIN_PATHS` и `A11Y_BROWSERS` описаны в [ui.md](ui.md).

Для `pnpm test:e2e` нужны запущенные `pnpm dev`, `pnpm worker:dev` и инфраструктура; при наличии `playwright-core` используется Playwright, иначе встроенный CDP-драйвер. Фикстуры, переменные окружения, отчёты и ограничения описаны в [e2e.md](e2e.md).

## 6. Проверка после установки

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Ожидаемый результат:

- shared-пакет собирается без ошибок;
- API проходит TypeScript-проверку и Nest-сборку;
- SPA собирается Vite;
- тесты shared проходят;
- форматирование соответствует Prettier;
- `pnpm infra:up` поднимает все сервисы в статусе `healthy`.

## 7. Если что-то не работает

### `pnpm` не распознан

Установите pnpm через Corepack:

```bash
corepack enable
```

Либо установите pnpm глобально:

```bash
npm install -g pnpm@10.34.10
```

### Порт уже занят

Измените `API_PORT` и при необходимости порт Vite в `apps/web/vite.config.ts`, затем перезапустите `pnpm dev`.

### SPA показывает «API недоступен»

Проверьте:

- запущен ли API на ожидаемом порту;
- совпадает ли `VITE_API_URL` с адресом API;
- входит ли origin SPA в `WEB_ORIGIN`;
- отвечает ли `GET /api/v1/health/live`.

## 8. Связанные документы

- [Структура репозитория](repository-structure.md)
- [Backend foundation](backend.md)
- [Соглашения API](api-conventions.md)
- [Фоновые задачи](queues.md)
- [Docker-развёртывание](../operations/docker.md)
- [Соглашения разработки](conventions.md)
- [Архитектурный обзор](../architecture/overview.md)
- [Статус реализации](../project/status.md)
