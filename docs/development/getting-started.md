# Быстрый старт

Актуально на **23.12.2026**.

## 1. Требования

- Node.js 20 или новее;
- pnpm 10 или новее;
- Git;
- Docker — потребуется начиная с задачи `INF-02` для PostgreSQL, Redis, Elasticsearch, MinIO и Mailpit.

Проверка версий:

```bash
node --version
pnpm --version
```

Проект зафиксирован на:

- Node.js `>=20`;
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

На текущем этапе API читает переменные окружения процесса. Автоматическая загрузка файла `.env` появится в задаче `INF-04`, поэтому сейчас переменные нужно задать в оболочке или в настройках IDE.

Пример для PowerShell:

```powershell
$env:API_PORT = "3000"
$env:WEB_ORIGIN = "http://localhost:5173"
```

## 4. Запуск разработки

```bash
pnpm dev
```

Команда:

1. собирает `packages/shared`;
2. запускает API в watch-режиме;
3. запускает Vite-сервер SPA.

После запуска:

- SPA: http://localhost:5173
- API: http://localhost:3000/api/v1
- health-check: http://localhost:3000/api/v1/health/live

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
| `pnpm --filter @authority/api start` | Запуск собранного API |
| `pnpm --filter @authority/web preview` | Предпросмотр собранного SPA |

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
- форматирование соответствует Prettier.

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
- [Соглашения разработки](conventions.md)
- [Архитектурный обзор](../architecture/overview.md)
- [Статус реализации](../project/status.md)
