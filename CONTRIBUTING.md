# Contributing

## Требования

- Node.js 20 или новее (CI и Docker-образы используют Node.js 22);
- pnpm 10 или новее;
- Git;
- Docker Desktop или Docker Engine с Compose v2 — для PostgreSQL, Redis, Elasticsearch, S3-совместимого хранилища, Mailpit и ClamAV.

## Первый запуск

```bash
corepack enable
pnpm install
pnpm hooks:install
pnpm infra:up
pnpm --filter @authority/api db:migrate
pnpm dev
```

`pnpm hooks:install` подключает Husky-хуки для pre-commit и commit-msg. Шаблон переменных окружения находится в `.env.example`; Docker Compose и API читают корневой `.env` автоматически, при этом переменные окружения процесса имеют приоритет.

Полная документация проекта — в [docs/README.md](docs/README.md).

## Структура репозитория

```text
apps/
  api/              NestJS API
  web/              React + TypeScript + Vite
packages/
  shared/           общие типы, константы и контракты
infra/              init-скрипты PostgreSQL и S3-хранилища
docs/               ТЗ, проектное решение, план MVP и задачи
docker-compose.yml  локальные зависимости
```

## Основные команды

| Команда                                         | Назначение                               |
| ----------------------------------------------- | ---------------------------------------- |
| `pnpm dev`                                      | Запуск API и SPA одновременно            |
| `pnpm build`                                    | Сборка всех пакетов                      |
| `pnpm lint`                                     | ESLint по всему репозиторию              |
| `pnpm typecheck`                                | Проверка типов                           |
| `pnpm test`                                     | Тесты                                    |
| `pnpm format`                                   | Форматирование Prettier                  |
| `pnpm format:check`                             | Проверка форматирования                  |
| `pnpm infra:up`                                 | Поднять локальную инфраструктуру         |
| `pnpm infra:down`                               | Остановить инфраструктуру                |
| `pnpm infra:logs`                               | Логи инфраструктуры                      |
| `pnpm infra:ps`                                 | Статус контейнеров                       |
| `pnpm infra:reset`                              | Удалить контейнеры и тома                |
| `pnpm --filter @authority/api db:migrate`       | Применить миграции БД                    |
| `pnpm --filter @authority/api db:generate`      | Сгенерировать миграцию                   |
| `pnpm --filter @authority/api test:db`          | Проверить миграции на чистой БД          |
| `pnpm openapi:validate`                         | Проверить OpenAPI-спецификацию           |
| `pnpm --filter @authority/api openapi:validate` | Локальная проверка OpenAPI из пакета API |
| `pnpm worker:dev`                               | Запустить worker в watch-режиме          |
| `pnpm worker:start`                             | Запустить собранный worker               |
| `pnpm test:queues`                              | Проверить очереди, retry и DLQ           |
| `pnpm test:search`                              | Проверить поиск и outbox-синхронизацию   |
| `pnpm test:e2e`                                 | Запустить E2E-сценарии MVP               |
| `pnpm perf:generate`                            | Сгенерировать набор данных для нагрузки  |
| `pnpm perf:load`                                | Запустить нагрузочный прогон             |
| `pnpm ux:audit` / `pnpm a11y:audit`             | UX/доступность аудит (Playwright)        |
| `pnpm stack:up`                                 | Собрать и поднять полный Docker-стек     |
| `pnpm stack:down`                               | Остановить полный Docker-стек            |
| `pnpm stage:up`                                 | Поднять стек с Caddy HTTPS               |
| `pnpm stage:down`                               | Остановить стек с Caddy                  |

## Ветвление

- `main` — защищённая основная ветка;
- `feat/<краткое-название>` — новая функциональность;
- `fix/<краткое-название>` — исправление;
- `chore/<краткое-название>` — инфраструктура и обслуживание;
- `docs/<краткое-название>` — документация.

Изменения попадают в `main` только через pull request. Нужен как минимум один ревью и успешные проверки CI.

## Коммиты

Используется Conventional Commits. Примеры:

```text
feat(api): add health endpoint
fix(web): handle offline API status
docs: update MVP roadmap
chore(repo): configure linting
```

Допустимые типы: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`.

## Проверки перед PR

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm openapi:validate
```

## Секреты и данные

- Не коммитить `.env`, токены, пароли и ключи API.
- Для переменных окружения использовать `.env.example`.
- Не добавлять в логи персональные данные, пароли и токены.
- Новые внешние зависимости согласовывать с архитектурой и проверять на уязвимости.
