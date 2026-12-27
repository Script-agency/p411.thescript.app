# Структура репозитория

Актуально на **26.12.2026**.

## 1. Верхний уровень

```text
.
├─ apps/
│  ├─ api/                  NestJS API
│  └─ web/                  React + TypeScript + Vite
├─ packages/
│  └─ shared/               общие типы, константы и контракты
├─ docs/                    требования, архитектура и процесс разработки
├─ infra/                   конфигурация и init-скрипты инфраструктуры
├─ docker/                  Dockerfile API/web, Nginx и Caddy
├─ docker-compose.yml       инфраструктура и профиль app
├─ .env.example             шаблон переменных окружения
├─ .gitattributes           LF для shell-скриптов и хуков
├─ .github/                 шаблон PR, workflow CI/security и Dependabot
├─ .husky/                  Git-хуки
├─ .vscode/                 настройки и рекомендации VS Code
├─ package.json             корневые скрипты и инструменты
├─ scripts/                 Playwright-аудиты UX/доступности, E2E (`e2e/`) и нагрузочные сценарии (`perf/`, k6)
├─ pnpm-workspace.yaml      список workspace-пакетов
├─ pnpm-lock.yaml           зафиксированные версии зависимостей
├─ tsconfig.base.json       общие настройки TypeScript
├─ eslint.config.mjs        ESLint
├─ .prettierrc.json         Prettier
├─ commitlint.config.mjs    Commitlint
├─ .editorconfig            единые настройки редактора
├─ CONTRIBUTING.md          правила работы с репозиторием
└─ readme.md                README проекта: быстрый старт, команды, окружение и структура
```

## 2. `apps/api`

Назначение: REST API на NestJS.

```text
apps/api/
├─ src/
│  ├─ main.ts               bootstrap, CORS, глобальный префикс
│  ├─ app.module.ts         корневой модуль
│  ├─ app.setup.ts          общая настройка приложения, CORS, Helmet, CSRF и body limits
│  ├─ instrument.ts         ранняя инициализация Sentry
│  ├─ auth/                 регистрация, сессии, сброс пароля, JWT и guard
│  ├─ config/               env schema, пути .env, CORS
│  ├─ common/
│  │  ├─ errors/            Problem Details и глобальный фильтр
│  │  ├─ http/              requestId и контекст запроса
│  │  ├─ captcha/           hCaptcha/Yandex-заготовка
│  │  ├─ logging/           конфигурация pino
│  │  ├─ rate-limit/        Redis-лимитер, глобальный guard и Retry-After
│  │  └─ security/          CSRF, cookie, security-заголовки и политика HTTPS-origin
│  ├─ health/               health endpoints и indicators
│  ├─ infrastructure/       клиенты PostgreSQL, Redis, ES, S3 и Drizzle
│  ├─ mail/                 провайдер, шаблоны, шифрование токенов, журнал доставки и MailService
│  ├─ profile/              профиль, тема, аватар и смена пароля
│  ├─ entries/              записи, жизненный цикл, права, Markdown, идемпотентность и purge
│  ├─ admin/                пользователи, роли, блокировка и защита администраторов
│  ├─ audit/                запись аудита, API и UI журнала
│  ├─ settings/             типизированные настройки, кеш и API/UI
│  ├─ files/                вложения, filePolicy, ClamAV и viewer-привязанные подписи
│  ├─ comments/             комментарии, права и мягкое удаление
│  ├─ search/               шаблон/маппинг, анализаторы, indexer, outbox, API поиска и автодополнение
│  ├─ outbox/               сервис публикации транзакционных событий
│  ├─ categories/           дерево категорий, seed и административный CRUD
│  ├─ tags/                 теги, автодополнение, rename/merge/delete
│  ├─ database/             Drizzle-схема данных
│  ├─ openapi/              загрузка спецификации и Swagger UI
│  ├─ queue/                BullMQ producer и очереди system/mail/dead-letter
│  ├─ worker/               worker, processor-ы (system, mail, outbox, purge), DLQ, метрики и очистка истёкших записей
│  ├─ worker.ts             отдельный процесс worker
│  └─ sentry/               sanitizer событий и breadcrumbs
├─ openapi/                 OpenAPI 3.1 YAML-контракт
├─ scripts/                 служебные скрипты, включая проверку OpenAPI
├─ drizzle/                 SQL-миграции и метаданные Drizzle
├─ test/                    unit, e2e- и интеграционные тесты
├─ vitest.config.mts        конфигурация тестов API
├─ drizzle.config.ts        конфигурация Drizzle Kit
├─ nest-cli.json            конфигурация Nest CLI
├─ tsconfig.json            TypeScript для API
├─ tsconfig.build.json      сборка без тестов
└─ package.json
```

Текущие endpoints:

- `GET /api/v1/health/live`;
- `GET /api/v1/health/ready`;
- `POST /api/v1/auth/register`;
- `POST /api/v1/auth/email/verify`;
- `POST /api/v1/auth/email/resend`;
- `POST /api/v1/auth/login`;
- `POST /api/v1/auth/refresh`;
- `POST /api/v1/auth/logout`;
- `POST /api/v1/auth/logout-all`;
- `POST /api/v1/auth/password/forgot`;
- `POST /api/v1/auth/password/reset`;
- `POST /api/v1/auth/password/change`;
- `GET /api/v1/me`;
- `PATCH /api/v1/me`;
- `POST /api/v1/me/avatar`;
- `GET /api/v1/avatars/{userId}`;
- `GET /api/v1/me/entries`;
- `GET/POST /api/v1/entries`;
- `GET/PATCH/DELETE /api/v1/entries/{id}`;
- `POST /api/v1/entries/{id}/publish`;
- `POST /api/v1/entries/{id}/unpublish`;
- `POST /api/v1/entries/{id}/hide`;
- `POST /api/v1/entries/{id}/unhide`;
- `POST /api/v1/entries/{id}/restore`;
- `GET /api/v1/entries/{id}/export/markdown`;
- `GET/POST /api/v1/entries/{id}/attachments`;
- `GET /api/v1/attachments/{id}`;
- `GET /api/v1/attachments/{id}/link`;
- `GET /api/v1/attachments/{id}/content`;
- `GET/POST /api/v1/entries/{id}/comments`;
- `PATCH/DELETE /api/v1/comments/{id}`;
- `GET /api/v1/categories`;
- `GET /api/v1/tags`;
- `GET /api/v1/tags/autocomplete`;
- `GET /api/v1/search`;
- `GET /api/v1/search/suggest`;
- `POST /api/v1/admin/categories`;
- `PATCH/DELETE /api/v1/admin/categories/{id}`;
- `GET /api/v1/admin/tags`;
- `PATCH/DELETE /api/v1/admin/tags/{id}`;
- `POST /api/v1/admin/tags/merge`;
- `GET /api/v1/admin/users`;
- `PATCH /api/v1/admin/users/{id}`;
- `GET /api/v1/admin/audit`;
- `GET/PATCH /api/v1/admin/settings`.

Планируемые доменные модули перечислены в [архитектурном обзоре](../architecture/overview.md).

## 3. `apps/web`

Назначение: SPA-клиент на React.

```text
apps/web/
├─ src/
│  ├─ main.tsx              точка входа
│  ├─ App.tsx               маршруты SPA
│  ├─ api.ts                fetch, access token, CSRF и auto-refresh
│  ├─ auth/                 AuthProvider и состояние сессии
│  ├─ components/           Layout с skip-link/мобильной навигацией, ThemeSelect, ResendEmailForm и states/ (Loading/Empty/Error/Forbidden/LimitExceeded)
│  ├─ ui/                   Alert, доступный ConfirmProvider/useConfirm и единый маппинг ошибок API
│  ├─ theme/                тема: storage, resolve, ThemeProvider и тесты
│  ├─ pages/                главная, auth, профиль, каталог, поиск, мои записи, запись, админ-страницы и настройки
│  ├─ entries/              статусы, карточка, автор, фильтры, вложения, экспорт Markdown, форма, комментарии, MarkdownEditor, CodeBlock и предпросмотр
│  ├─ search/               глобальный поиск, подсказки, debounce, карточка результата и URL-состояние
│  ├─ taxonomy/             дерево категорий, использование тегов, маппинг ошибок и тесты
│  ├─ index.css             дизайн-токены, тёмная/светлая темы, layout, auth-страницы, админка и состояния
│  └─ vite-env.d.ts         типы Vite
├─ public/
│  └─ theme-init.js         pre-paint темы до загрузки приложения (CSP script-src 'self')
├─ index.html               подключает /theme-init.js до модуля приложения
├─ vite.config.ts           dev-сервер и proxy /api
├─ tsconfig.json
└─ package.json
```

Реализованы маршруты `/`, auth-страницы, `/me`, `/me/entries`, `/entries`, `/search`, `/entries/new`, `/entries/:id`, `/entries/:id/edit`, `/admin/users`, `/admin/categories`, `/admin/tags`, `/admin/audit` и `/admin/settings`. Главная проверяет доступность API и показывает статус подключения; `/entries` — публичный каталог опубликованных записей; `/search` — полнотекстовый поиск с подсказками и фильтрами.

## 4. `packages/shared`

Назначение: один источник общих констант, типов и контрактов для frontend и backend.

```text
packages/shared/
├─ src/
│  ├─ index.ts              экспорт констант, типов и функций
│  └─ index.test.ts         тесты shared-пакета
├─ tsconfig.json
└─ package.json
```

Пакет собирается командой:

```bash
pnpm --filter @authority/shared build
```

Результат находится в `packages/shared/dist`. Каталог `dist` не коммитится.

## 5. `infra`

Каталог содержит конфигурацию, которая монтируется в контейнеры:

```text
infra/
├─ postgres/
│  └─ init/
│     └─ 01-extensions.sql  расширения citext и pgcrypto
└─ silo/
   └─ start.sh              запуск S3-сервера и создание приватного бакета
```

Сам стек описан в [`docker-compose.yml`](../../docker-compose.yml), а инструкция — в [инфраструктуре](infrastructure.md).

## 6. `docs`

```text
docs/
├─ README.md                        индекс документации
├─ Authority_TZ.md                  актуальное ТЗ
├─ PROJECT_SOLUTION.md              проектное решение
├─ issues.md                        декомпозиция задач
├─ tech-spec.md                     указатель на актуальную спецификацию
├─ user-guide.md                    руководство пользователя MVP
├─ admin-guide.md                   руководство администратора MVP
├─ CHANGELOG.md                     журнал изменений MVP
├─ mvp/
│  └─ MVP_ROADMAP.md                границы MVP и модульный план
├─ architecture/
│  └─ overview.md                   текущая архитектура
├─ adr/
│  ├─ README.md                     реестр ADR
│  ├─ 0001-monorepo-and-stack.md
│  ├─ 0002-shared-contracts.md
│  ├─ 0003-quality-gates.md
│  ├─ 0004-object-storage-silo.md
│  ├─ 0005-backend-foundation.md
│  ├─ 0006-drizzle-and-mvp-schema.md
│  ├─ 0007-api-conventions-and-openapi.md
│  ├─ 0008-bullmq-worker.md
│  ├─ 0009-docker-stack-and-images.md
│  ├─ 0010-security-headers-csrf-https.md
│  ├─ 0011-registration-email-verification.md
│  ├─ 0012-stateless-access-and-rotating-refresh.md
│  ├─ 0013-password-reset-and-session-revocation.md
│  ├─ 0014-profile-settings-and-avatar-storage.md
│  ├─ 0015-rate-limiting-and-login-protection.md
│  ├─ 0016-rbac-core-and-entry-policy.md
│  ├─ 0017-entries-crud-and-idempotency.md
│  ├─ 0018-my-entries-and-basic-editor.md
│  ├─ 0019-categories-and-tags.md
│  ├─ 0020-entry-editor-and-safe-markdown-preview.md
│  ├─ 0021-markdown-editor-modes-and-hotkeys.md
│  ├─ 0022-code-block-highlighting-and-copy.md
│  ├─ 0023-markdown-xss-protection.md
│  ├─ 0024-secure-attachments.md
│  ├─ 0025-entry-page-cards-and-views.md
│  ├─ 0026-comments.md
│  ├─ 0027-backend-filters.md
│  ├─ 0028-filter-ui-and-url-state.md
│  ├─ 0029-search-index-and-analyzers.md
│  ├─ 0030-search-outbox-sync.md
│  ├─ 0031-search-api.md
│  ├─ 0032-search-autocomplete.md
│  ├─ 0033-search-ui.md
│  ├─ 0034-attachments-ui.md
│  ├─ 0035-security-ci.md
│  ├─ 0036-admin-users-and-audit.md
│  ├─ 0037-audit-log-api-and-ui.md
│  ├─ 0038-platform-settings.md
│  ├─ 0039-taxonomy-admin-and-sync.md
│  ├─ 0040-entry-lifecycle-and-final-cleanup.md
│  ├─ 0041-entry-markdown-export.md
│  ├─ 0042-email-queue-templates-and-delivery-log.md
│  ├─ 0043-theme-tokens-and-prepaint.md
│  ├─ 0044-screen-states-errors-and-accessible-confirm.md
│  ├─ 0045-e2e-playwright-with-cdp-fallback.md
│  └─ 0046-pg-trgm-entry-list-search.md
├─ database/
│  └─ schema.md             ER-диаграмма, словарь данных, миграции
├─ development/
│  ├─ getting-started.md
│  ├─ infrastructure.md
│  ├─ backend.md
│  ├─ api-conventions.md
│  ├─ queues.md
│  ├─ auth.md
│  ├─ sessions.md
│  ├─ password-reset.md
│  ├─ email.md
│  ├─ ui.md
│  ├─ profile.md
│  ├─ rate-limiting.md
│  ├─ rbac.md
│  ├─ entries.md
│  ├─ my-entries.md
│  ├─ taxonomy.md
│  ├─ entry-editor.md
│  ├─ code-blocks.md
│  ├─ entry-page.md
│  ├─ export.md
│  ├─ comments.md
│  ├─ filters.md
│  ├─ filter-ui.md
│  ├─ search-index.md
│  ├─ search-sync.md
│  ├─ search-api.md
│  ├─ search-suggest.md
│  ├─ search-ui.md
│  ├─ attachments-ui.md
│  ├─ e2e.md
│  ├─ performance.md
│  ├─ admin-users.md
│  ├─ audit.md
│  ├─ settings.md
│  ├─ repository-structure.md
│  └─ conventions.md
├─ project/
│  ├─ status.md
│  └─ development-plan.md
├─ operations/
│  ├─ docker.md             Docker-образы, Compose app и registry
│  └─ email-deliverability.md  SPF/DKIM/DMARC, SMTP и мониторинг доставки
├─ security/
│  ├─ security-baseline.md
│  ├─ markdown-and-xss.md
│  ├─ file-uploads.md
│  └─ vulnerability-management.md
└─ reports/
   ├─ QA-01-e2e-report.md
   ├─ PERF-01-load-report.md
   └─ MVP-acceptance-report.md
```

## 7. Генерируемые и локальные каталоги

Не коммитятся:

- `node_modules/`;
- `dist/`;
- `coverage/`;
- `.env`;
- `.vite/`;
- локальные кеши и инструменты.

Правила исключений описаны в [`.gitignore`](../../.gitignore).

## 8. Что куда добавлять

| Что нужно | Куда |
| --- | --- |
| Новый API-модуль | `apps/api/src/<module>` |
| Новый экран SPA | `apps/web/src/<feature>` |
| Общий тип или константа | `packages/shared/src` |
| Изменение схемы БД | `apps/api/src/database/schema.ts` и новая миграция в `apps/api/drizzle` |
| Новый API-контракт | `apps/api/openapi/authority.openapi.yaml` и `docs/development/api-conventions.md` |
| Новая фоновая очередь | `apps/api/src/queue`, `apps/api/src/worker`, документация в `docs/development/queues.md` |
| Архитектурное решение | `docs/adr/` |
| Описание новой функции | `docs/architecture/` или `docs/project/` |
| Инструкция для разработчиков | `docs/development/` |
| Правила безопасности | `docs/security/` |
| Требования и планы | соответствующие документы в `docs/` |
