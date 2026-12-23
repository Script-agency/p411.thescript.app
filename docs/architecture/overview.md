# Архитектурный обзор

Актуально на **23.12.2026**. Документ описывает текущий каркас репозитория и направление развития архитектуры.

## 1. Назначение

Authority — веб-платформа обмена знаниями для команд разработки. MVP строится как модульный монолит с отдельным SPA-клиентом и общим пакетом контрактов. Такой подход позволяет быстро запустить базовые сценарии и позже выделять модули без переписывания ядра.

## 2. Текущая схема

```text
┌──────────────────────────────┐
│   apps/web (React + Vite)    │
│   SPA-клиент                 │
└──────────────┬───────────────┘
               │ REST /api/v1
               │ (dev: Vite proxy /api)
               ▼
┌──────────────────────────────┐       ┌──────────────────────────────┐
│   apps/api (NestJS)          │       │  worker (apps/api/worker.ts) │
│   REST API, health-check     │       │  BullMQ processors/DLQ       │
└──────────────┬───────────────┘       └──────────────┬───────────────┘
               │                                      │
               │ health-check и будущие модули        │ фоновые задачи
               ▼                                      ▼
      Docker Compose (INF-02):
      PostgreSQL / Redis / Elasticsearch / S3 (Silo) /
      Mailpit / ClamAV

┌──────────────────────────────┐
│   packages/shared            │
│   общие типы и константы     │
└──────────────┬───────────────┘
               │ импортируется
       ┌───────┴────────┐
       ▼                ▼
   apps/web         apps/api
```

## 3. Компоненты репозитория

| Компонент | Расположение | Ответственность |
| --- | --- | --- |
| SPA-клиент | `apps/web` | Интерфейс пользователя, статус API, auth-страницы, профиль, публичный каталог, мои записи, форма создания, страница/карточка и Markdown-редактор |
| API-сервер | `apps/api` | REST API, health endpoints, конфигурация, ошибки, логи, Sentry и будущие доменные модули |
| Общие контракты | `packages/shared` | Константы, типы и функции, используемые обоими приложениями |
| Схема данных | `apps/api/src/database`, `apps/api/drizzle` | Drizzle-схема БД, SQL-миграции и типизированный клиент |
| API-контракт | `apps/api/openapi`, `docs/development/api-conventions.md` | OpenAPI 3.1, Swagger UI, соглашения REST, ошибок и пагинации |
| Очереди и worker | `apps/api/src/queue`, `apps/api/src/worker` | BullMQ producer, отдельный worker-процесс, retries, DLQ и метрики |
| Docker-стек | `docker/`, `docker-compose.yml` | Образы API/worker/web, миграции, профиль `app` и HTTPS-профиль `stage` |
| Security-контур | `apps/api/src/app.setup.ts`, `apps/api/src/common/security`, `docker/caddy`, `.github/workflows/security.yml` | Helmet, CSP, CORS, CSRF, безопасные cookie, HTTPS и HSTS, SAST, аудит зависимостей, secret scanning, Trivy и ZAP |
| Аутентификация | `apps/api/src/auth`, `apps/api/src/mail`, `apps/web/src/auth`, `apps/web/src/pages` | Регистрация, Argon2id, подтверждение email, JWT/refresh-сессии, reset/logout и SPA-страницы |
| Профиль | `apps/api/src/profile`, `apps/web/src/pages/ProfilePage.tsx` | Профиль, тема, аватар в S3, смена пароля и настройки |
| Записи | `apps/api/src/entries`, `apps/web/src/pages`, `apps/web/src/entries` | CRUD статей/сниппетов, статусы, публикация, мягкое удаление, восстановление, теги, идемпотентность, серверные фильтры и UI панели фильтров с состоянием в URL, форма создания/редактирования, публичный каталог, карточка, счётчик уникальных просмотров, MarkdownEditor, безопасный предпросмотр и блоки кода |
| Категории и теги | `apps/api/src/categories`, `apps/api/src/tags` | Дерево категорий, seed, автодополнение тегов и административное управление таксономией |
| Вложения | `apps/api/src/files`, `apps/api/src/worker`, `apps/web/src/entries` | Белый список, приватный S3, ClamAV-сканирование, карантин, список, drag-and-drop, прогресс и подписанное скачивание |
| Комментарии | `apps/api/src/comments`, `apps/web/src/entries` | Markdown-комментарии, права автора, базовая модерация администратора и мягкое удаление |
| Поиск | `apps/api/src/search`, `apps/api/src/outbox`, `apps/web/src/search` | Версионированный индекс Elasticsearch, алиас, ru/en-анализаторы, outbox с ретраями и DLQ, `GET /search` и `/search/suggest`, глобальное поле в шапке, страница `/search`, подсветка, фильтры и cursor-пагинация API |
| Локальная инфраструктура | `docker-compose.yml`, `infra` | PostgreSQL, Redis, Elasticsearch, S3-хранилище, Mailpit, ClamAV |
| Документация | `docs` | Требования, архитектура, ADR, планы и статус |
| Конфигурация репозитория | корень | pnpm workspaces, TypeScript, ESLint, Prettier, Husky, commitlint |

## 4. Границы модулей

На текущем этапе в API есть базовые модули `health`, `infrastructure`, `queue`, `worker`, `auth` (регистрация, вход, сессии, восстановление пароля и глобальные guard-ы), `profile` (профиль, тема, аватар и смена пароля), `entries` (записи, статусы, публикация, восстановление и идемпотентность), `categories` и `tags` (таксономия и административное управление), а также модули `files` (безопасные вложения и антивирусная проверка), `comments` (комментарии и базовая модерация), `search` (шаблон/маппинг индекса, анализаторы, outbox-воркер, API поиска и автодополнение) и `outbox` (публикация событий в транзакциях), общий слой ошибок, логирования, rate limiting и конфигурации. Остальные доменные модули появятся на следующих этапах:

- `search`;
- `comments`;
- `files`;
- `moderation`;
- `admin`;
- `audit`;
- `settings`;
- `outbox` и `jobs`.

Правило: модуль владеет своими данными и не обращается напрямую к таблицам другого модуля. Взаимодействие идёт через сервисы и события.

## 5. Потоки данных

### 5.1. Веб-клиент → API

1. Браузер загружает SPA.
2. SPA выполняет запрос к API.
3. API проверяет права, валидирует входные данные и возвращает ответ.
4. Ошибки возвращаются в формате Problem Details с `requestId`.
5. Каждый запрос получает `x-request-id`; значение попадает в структурированные логи.

### 5.2. Dev-режим

- Vite запускается на `http://localhost:5173`.
- API запускается на `http://localhost:3000`.
- В Vite настроен proxy для `/api` на API.
- Текущая стартовая страница использует `VITE_API_URL` или значение по умолчанию `http://localhost:3000/api/v1`.
- CORS API разрешает origin из `WEB_ORIGIN`, по умолчанию `http://localhost:5173`.

### 5.3. Health-check

| Endpoint | Назначение |
| --- | --- |
| `GET /api/v1/health/live` | Проверка, что процесс API запущен |
| `GET /api/v1/health/ready` | Проверка PostgreSQL, Redis, Elasticsearch и S3; при недоступности возвращает 503 |

`live` не зависит от внешних сервисов. `ready` использует отдельные health indicators и не раскрывает учётные данные.

### 5.4. Фоновые задачи

API ставит задачи в Redis-очередь BullMQ через `QueueProducerService`. Отдельный процесс `apps/api/src/worker.ts` загружает `WorkerModule` и обрабатывает очередь. При исчерпании попыток задача переносится в DLQ. Worker и API используют разные экземпляры очередей, но один Redis. Подробности — в [документации очередей](../development/queues.md) и [ADR-0008](../adr/0008-bullmq-worker.md).

### 5.5. Локальная инфраструктура

Сервисы зависимостей запускаются через `pnpm infra:up`. API подключается к ним по хостовым loopback-портам из `.env`; инфраструктурные клиенты создаются в `InfrastructureModule`. Внутри Docker-сети для будущих контейнеров приложений доступны service names. Подробности, включая замену публичных образов MinIO на Silo, — в [инфраструктуре](../development/infrastructure.md) и [ADR-0004](../adr/0004-object-storage-silo.md).

Базовая конфигурация, формат ошибок, request ID, логи и Sentry описаны в [backend.md](../development/backend.md) и [ADR-0005](../adr/0005-backend-foundation.md).

Схема MVP, миграции и типизированный Drizzle-клиент (`DRIZZLE`) описаны в [модели данных](../database/schema.md) и [ADR-0006](../adr/0006-drizzle-and-mvp-schema.md).

## 6. Общие контракты

`packages/shared` собирается в CommonJS и публикует:

- `APP_NAME`;
- `API_PREFIX`;
- тип `ApiHealthResponse`;
- функцию `getApiHealth()`.

Причина выбора CommonJS и порядок сборки описаны в [ADR-0002](../adr/0002-shared-contracts.md).

## 7. Запланированная целевая архитектура

После этапов 1–4 компоненты должны выглядеть так:

```text
SPA (React)
    │ REST + SSE
    ▼
API (NestJS, модульный монолит)
    ├─ PostgreSQL — источник истины
    ├─ Elasticsearch — поиск
    ├─ Redis + BullMQ — кеш, очереди, rate limiting
    ├─ S3/MinIO — вложения
    ├─ SMTP — email
    └─ внешние ИИ-провайдеры через адаптер
```

Ключевые принципы:

- PostgreSQL — источник истины, поисковый индекс восстанавливается из него.
- Изменения данных и запись события в outbox выполняются в одной транзакции.
- Фоновые worker-процессы обрабатывают индексацию, файлы, email и аналитику.
- Доступ проверяется на сервере для каждого объекта.
- Абстракции `SearchService`, `FileStorage`, `MailSender`, `AuditWriter`, `PermissionService`, `SettingsService` позволяют подключать новые модули.

Подробный план MVP и подключения модулей — в [MVP Roadmap](../mvp/MVP_ROADMAP.md).

## 8. Принятые ограничения текущего каркаса

- Схема БД ядра MVP и Drizzle-клиент готовы, но доменные endpoints и репозитории ещё не реализованы.
- Таблицы комнат, ИИ, шаблонов, архивов, жалоб и уведомлений появятся на будущих этапах.
- Нет аутентификации и доменных сущностей.
- CI workflow запускает проверки качества и безопасности, публикует Docker-образы в GHCR, но stage-стенд, HTTPS и деплой ещё не настроены; ZAP baseline ожидает `STAGE_URL`.
- Локальный full-stack поднимается через `pnpm stack:up`; подробности — в [Docker-развёртывании](../operations/docker.md).
- Нет проверки прав, rate limiting, security-заголовков и CSRF-защиты.
- OpenAPI-контракт описывает операции этапа 1, но большинство из них пока имеет статус `planned`; Swagger UI доступен по `/api/docs`.
- Sentry проверен на уровне конфигурации и redaction; реальная отправка требует DSN.
- Очереди содержат системную задачу, сканирование вложений, поиск через outbox и DLQ; обработчики email и аналитики ещё не подключены. Bull Board и Prometheus-экспорт метрик отсутствуют.
- Реальный stage-домен, внешние проверки CSP/ZAP и автоматический деплой ещё не настроены.

Эти ограничения закрываются задачами этапа 0 и этапа 1 из [issues.md](../issues.md).
