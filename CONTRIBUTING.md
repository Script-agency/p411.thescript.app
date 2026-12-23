# Contributing

## Требования

- Node.js 20 или новее;
- pnpm 10 или новее;
- Git;
- Docker — понадобится на следующем шаге для PostgreSQL, Redis, Elasticsearch и MinIO.

## Первый запуск

```bash
corepack enable
pnpm install
pnpm hooks:install
pnpm dev
```

`pnpm hooks:install` подключает Husky-хуки для pre-commit и commit-msg. Шаблон переменных окружения находится в `.env.example`; на текущем этапе переменные задаются в окружении, автоматическая загрузка `.env` появится в задаче `INF-04`.

Полная документация проекта — в [docs/README.md](docs/README.md).

## Структура репозитория

```text
apps/
  api/              NestJS API
  web/              React + TypeScript + Vite
packages/
  shared/           общие типы, константы и контракты
docs/               ТЗ, проектное решение, план MVP и задачи
```

## Основные команды

| Команда             | Назначение                    |
| ------------------- | ----------------------------- |
| `pnpm dev`          | Запуск API и SPA одновременно |
| `pnpm build`        | Сборка всех пакетов           |
| `pnpm lint`         | ESLint по всему репозиторию   |
| `pnpm typecheck`    | Проверка типов                |
| `pnpm test`         | Тесты                         |
| `pnpm format`       | Форматирование Prettier       |
| `pnpm format:check` | Проверка форматирования       |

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
```

## Секреты и данные

- Не коммитить `.env`, токены, пароли и ключи API.
- Для переменных окружения использовать `.env.example`.
- Не добавлять в логи персональные данные, пароли и токены.
- Новые внешние зависимости согласовывать с архитектурой и проверять на уязвимости.
