# Документация проекта Authority

Актуально на **28.12.2026**. Документация описывает требования, архитектурные решения, текущее состояние реализации и правила разработки.

## С чего начать

| Если нужно | Документ |
| --- | --- |
| Понять продукт и требования | [Техническое задание](Authority_TZ.md) |
| Посмотреть архитектурное решение | [Проектное решение](PROJECT_SOLUTION.md) |
| Понять, что входит в MVP | [MVP Roadmap](mvp/MVP_ROADMAP.md) |
| Найти ближайшие задачи | [Декомпозиция задач](issues.md) |
| Запустить проект локально | [Быстрый старт](development/getting-started.md) |
| Изучить руководство пользователя MVP | [Руководство пользователя](user-guide.md) |
| Изучить руководство администратора MVP | [Руководство администратора](admin-guide.md) |
| Посмотреть журнал изменений MVP | [Журнал изменений](CHANGELOG.md) |
| Посмотреть отчёт о приёмке MVP | [Отчёт о приёмке](reports/MVP-acceptance-report.md) |
| Посмотреть итоги исправлений код-ревью | [План исправлений P0–P3](reports/code-review-remediation-plan.md) |
| Прогнать E2E-сценарии MVP | [E2E-тесты](development/e2e.md) |
| Провести нагрузочное тестирование | [Нагрузочное тестирование](development/performance.md) |
| Поднять PostgreSQL, Redis, Elasticsearch, S3, Mailpit и ClamAV | [Локальная инфраструктура](development/infrastructure.md) |
| Понять конфигурацию, ошибки, логи и health API | [Backend foundation](development/backend.md) |
| Посмотреть таблицы, связи и миграции БД | [Модель данных](database/schema.md) |
| Узнать правила REST API и OpenAPI | [Соглашения API](development/api-conventions.md) |
| Понять UI, layout, темы, состояния и доступность | [Интерфейс](development/ui.md) |
| Запустить и понять фоновые задачи | [Фоновые задачи (BullMQ)](development/queues.md) |
| Поднять весь стек в Docker | [Docker-развёртывание](operations/docker.md) |
| Настроить SPF/DKIM/DMARC и доставку писем | [Доставляемость писем](operations/email-deliverability.md) |
| Понять регистрацию и подтверждение email | [Регистрация и подтверждение email](development/auth.md) |
| Понять вход, сессии и refresh | [Вход и сессии](development/sessions.md) |
| Понять восстановление пароля | [Восстановление пароля](development/password-reset.md) |
| Понять отправку писем, шаблоны и журнал доставки | [Email-сервис и шаблоны](development/email.md) |
| Настроить профиль и аватар | [Профиль и настройки](development/profile.md) |
| Понять лимиты и антибрутфорс | [Rate limiting и антибрутфорс](development/rate-limiting.md) |
| Работать с записями | [Записи базы знаний](development/entries.md) |
| Понять права и guard-ы | [RBAC и серверная авторизация](development/rbac.md) |
| Управлять пользователями и ролями | [Пользователи и роли](development/admin-users.md) |
| Проверить журнал аудита | [Журнал аудита](development/audit.md) |
| Настроить лимиты платформы | [Настройки платформы](development/settings.md) |
| Управлять своими записями | [Мои записи](development/my-entries.md) |
| Понять категории и теги | [Категории и теги](development/taxonomy.md) |
| Управлять категориями и тегами в админ-панели | [Категории и теги](development/taxonomy.md) |
| Создавать записи | [Форма записи](development/entry-editor.md) |
| Работать с блоками кода | [Блоки кода](development/code-blocks.md) |
| Открыть страницу записи | [Страница записи](development/entry-page.md) |
| Скачать запись в Markdown | [Экспорт записи](development/export.md) |
| Работать с комментариями | [Комментарии](development/comments.md) |
| Фильтровать выдачу записей | [Фильтры](development/filters.md) |
| Пользоваться панелью фильтров | [UI фильтров](development/filter-ui.md) |
| Настроить поисковый индекс | [Индекс Elasticsearch](development/search-index.md) |
| Синхронизировать индекс | [Синхронизация поиска](development/search-sync.md) |
| Искать записи через API | [Поисковый API](development/search-api.md) |
| Получать подсказки поиска | [Автодополнение поиска](development/search-suggest.md) |
| Искать через интерфейс | [UI поиска](development/search-ui.md) |
| Разобраться в структуре репозитория | [Структура репозитория](development/repository-structure.md) |
| Узнать правила разработки | [Соглашения разработки](development/conventions.md) |
| Понять текущую архитектуру | [Архитектурный обзор](architecture/overview.md) |
| Увидеть, что уже реализовано | [Статус реализации](project/status.md) |
| Узнать, что делаем дальше и в каком порядке | [План дальнейшей разработки](project/development-plan.md) |
| Проверить текущие меры безопасности | [Security baseline](security/security-baseline.md) |
| Понять защиту Markdown от XSS | [Markdown и XSS](security/markdown-and-xss.md) |
| Проверить безопасность вложений | [Загрузка и выдача вложений](security/file-uploads.md) |
| Загрузить и скачать вложение | [UI вложений](development/attachments-ui.md) |
| Проверить security-контур CI | [Проверки безопасности](security/vulnerability-management.md) |
| Понять принятые технические решения | [ADR](adr/README.md) |

## Структура документации

```text
docs/
  README.md                  этот индекс
  Authority_TZ.md            актуальное ТЗ, версия 1.2
  PROJECT_SOLUTION.md        проектное решение и архитектура
  issues.md                  декомпозиция задач по этапам
  tech-spec.md               краткий указатель на актуальную спецификацию
  user-guide.md              руководство пользователя MVP
  admin-guide.md             руководство администратора MVP
  CHANGELOG.md               журнал изменений MVP
  mvp/
    MVP_ROADMAP.md           границы MVP и план модулей
  architecture/
    overview.md              архитектура текущего каркаса
  adr/
    README.md                реестр архитектурных решений
    0001-monorepo-and-stack.md
    0002-shared-contracts.md
    0003-quality-gates.md
    0004-object-storage-silo.md
    0005-backend-foundation.md
    0006-drizzle-and-mvp-schema.md
    0007-api-conventions-and-openapi.md
    0008-bullmq-worker.md
    0009-docker-stack-and-images.md
    0010-security-headers-csrf-https.md
    0011-registration-email-verification.md
    0012-stateless-access-and-rotating-refresh.md
    0013-password-reset-and-session-revocation.md
    0014-profile-settings-and-avatar-storage.md
    0015-rate-limiting-and-login-protection.md
    0016-rbac-core-and-entry-policy.md
    0017-entries-crud-and-idempotency.md
    0018-my-entries-and-basic-editor.md
    0019-categories-and-tags.md
    0020-entry-editor-and-safe-markdown-preview.md
    0021-markdown-editor-modes-and-hotkeys.md
    0022-code-block-highlighting-and-copy.md
    0023-markdown-xss-protection.md
    0024-secure-attachments.md
    0025-entry-page-cards-and-views.md
    0026-comments.md
    0027-backend-filters.md
    0028-filter-ui-and-url-state.md
    0029-search-index-and-analyzers.md
    0030-search-outbox-sync.md
    0031-search-api.md
    0032-search-autocomplete.md
    0033-search-ui.md
    0034-attachments-ui.md
    0035-security-ci.md
    0036-admin-users-and-audit.md
    0037-audit-log-api-and-ui.md
    0038-platform-settings.md
    0039-taxonomy-admin-and-sync.md
    0040-entry-lifecycle-and-final-cleanup.md
    0041-entry-markdown-export.md
    0042-email-queue-templates-and-delivery-log.md
    0043-theme-tokens-and-prepaint.md
    0044-screen-states-errors-and-accessible-confirm.md
    0045-e2e-playwright-with-cdp-fallback.md
    0046-pg-trgm-entry-list-search.md
  development/
    getting-started.md       установка, запуск и проверки
    infrastructure.md        Docker Compose и локальные зависимости
    backend.md               конфигурация, ошибки, логи, health, Sentry
    api-conventions.md       REST, пагинация, ошибки, SSE, OpenAPI
    queues.md                BullMQ, worker, retries, DLQ и метрики
    auth.md                  регистрация, подтверждение email и rate limit
    sessions.md              вход, access/refresh, ротация и logout
    password-reset.md        forgot/reset, TTL, отзыв сессий
    email.md                 email-провайдер, шаблоны, очередь и журнал доставки
    ui.md                    layout, навигация, темы, состояния и доступность
    profile.md               профиль, тема, аватар, смена пароля
    rate-limiting.md         лимиты, логин-брутфорс и captcha-заготовка
    rbac.md                  guard-ы, роли и проверка владения
    admin-users.md           пользователи, роли, блокировка и аудит действий
    audit.md                 журнал аудита, API и интерфейс
    settings.md              настройки платформы, лимиты и кеш
    entries.md               записи, статусы, публикация и восстановление
    my-entries.md            личный кабинет, список записей и базовый редактор
    taxonomy.md              дерево категорий, seed и управление тегами
    entry-editor.md          форма записи и безопасный Markdown-предпросмотр
    code-blocks.md           подсветка синтаксиса и копирование кода
    entry-page.md            страница, карточка и просмотры записи
    export.md                экспорт записи в Markdown
    comments.md              комментарии, права и модерация
    filters.md               серверные фильтры выдачи записей
    filter-ui.md             панель фильтров и состояние в URL
    search-index.md          индекс Elasticsearch, анализаторы и алиас
    search-sync.md           outbox-синхронизация поискового индекса
    search-api.md            поисковый API, ранжирование и права
    search-suggest.md        автодополнение, популярные запросы и кеш
    search-ui.md             страница поиска, шапка и клавиатурная навигация
    attachments-ui.md        загрузка, список и скачивание вложений
    e2e.md                   сквозные E2E-сценарии MVP, фикстуры, CI и отчёты
    performance.md           генератор данных, k6-сценарии и нагрузочный прогон
    repository-structure.md  назначение каталогов и пакетов
    conventions.md           правила кода, веток и коммитов
  database/
    schema.md                 ER-диаграмма, словарь данных и миграции
  operations/
    docker.md                 образы, Compose-профиль app и CI registry
    email-deliverability.md    SPF/DKIM/DMARC, SMTP и мониторинг доставки
  project/
    status.md                статус реализации и известные ограничения
    development-plan.md      план дальнейшей разработки и порядок реализации
  security/
    security-baseline.md     реализованные и запланированные меры
    markdown-and-xss.md      серверная и клиентская защита Markdown
    file-uploads.md          загрузка, антивирус и выдача вложений
    vulnerability-management.md  проверки CI и процесс устранения уязвимостей
  reports/
    QA-01-e2e-report.md      отчёт прогона E2E-тестов MVP
    PERF-01-load-report.md   отчёт нагрузочного тестирования MVP
    MVP-acceptance-report.md отчёт о приёмке MVP
    code-review-remediation-plan.md трекер и итоги исправлений P0–P3
```

## Порядок чтения для нового разработчика

1. [MVP Roadmap](mvp/MVP_ROADMAP.md) — что именно строим сейчас.
2. [Быстрый старт](development/getting-started.md) — как запустить проект.
3. [Структура репозитория](development/repository-structure.md) — где что лежит.
4. [Локальная инфраструктура](development/infrastructure.md) — какие зависимости поднимаются в Docker.
5. [Backend foundation](development/backend.md) — как устроен базовый API.
6. [Модель данных](database/schema.md) — таблицы, связи и миграции.
7. [Соглашения API](development/api-conventions.md) — REST, ошибки, пагинация, идемпотентность, SSE.
8. [Фоновые задачи](development/queues.md) — worker, очереди, retries, DLQ.
9. [Архитектурный обзор](architecture/overview.md) — как компоненты связаны.
10. [Соглашения разработки](development/conventions.md) — как вносить изменения.
11. [Статус реализации](project/status.md) — что уже готово и что дальше.
12. [План дальнейшей разработки](project/development-plan.md) — порядок реализации этапов и контрольные точки.

## Правила ведения документации

- Документ должен отражать фактическое состояние репозитория, а не только планы.
- При изменении архитектуры, структуры пакетов, команд запуска или конфигурации обновляется соответствующий документ.
- Новые архитектурные решения оформляются как ADR в каталоге [`adr/`](adr/README.md).
- Планы и требования не смешиваются с описанием реализованного: для этого есть отдельные разделы «Реализовано» и «Запланировано».
- Все пути к файлам указываются относительно корня репозитория.
- Секреты, пароли, токены и реальные значения переменных окружения в документацию не попадают.
- Если документ устарел, он должен быть обновлён или явно помечен как исторический.

## Канонические источники

| Область | Источник истины |
| --- | --- |
| Требования к продукту | [Authority_TZ.md](Authority_TZ.md), версия 1.2 |
| Архитектурное решение | [PROJECT_SOLUTION.md](PROJECT_SOLUTION.md) |
| Декомпозиция работ | [issues.md](issues.md) |
| Границы MVP | [mvp/MVP_ROADMAP.md](mvp/MVP_ROADMAP.md) |
| Текущее состояние кода | [project/status.md](project/status.md) |
| План дальнейшей разработки | [project/development-plan.md](project/development-plan.md) |
| Технические решения | [adr/](adr/README.md) |
