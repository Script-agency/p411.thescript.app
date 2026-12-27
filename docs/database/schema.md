# Модель данных PostgreSQL

Актуально на **28.12.2026**. Схема реализована через Drizzle ORM, миграции лежат в `apps/api/drizzle`.

## 1. Границы схемы

Текущая миграция создаёт ядро MVP:

- пользователи и сессии;
- токены подтверждения email и сброса пароля;
- категории, теги и записи;
- вложения и комментарии;
- аудит, настройки, outbox и журнал доставки писем.

Сущности будущих модулей — комнаты, приглашения, ИИ-ключи, ИИ-диалоги, шаблоны, файлы архивов, жалобы, уведомления и аналитика — добавляются отдельными миграциями на своих этапах. Это позволяет не держать в MVP неиспользуемые таблицы.

## 2. ER-диаграмма

```mermaid
erDiagram
  users ||--o{ refresh_sessions : has
  users ||--o{ email_verification_tokens : has
  users ||--o{ password_reset_tokens : has
  users ||--o{ entries : authors
  users ||--o{ comments : writes
  users ||--o{ audit_logs : performs
  users ||--o{ settings : updates
  users ||--o{ categories : creates

  categories ||--o{ categories : parent
  categories ||--o{ entries : classifies

  entries ||--o{ entry_tags : has
  tags ||--o{ entry_tags : labels
  entries ||--o{ attachments : has
  entries ||--o{ comments : has
```

## 3. Перечисления

| Enum | Значения |
| --- | --- |
| `user_role` | `user`, `admin` |
| `user_status` | `active`, `blocked` |
| `entry_type` | `article`, `snippet` |
| `entry_status` | `draft`, `published`, `hidden`, `deleted` |
| `attachment_kind` | `image`, `file`, `archive` |
| `scan_status` | `pending`, `clean`, `infected`, `failed` |
| `comment_status` | `visible`, `hidden`, `deleted` |
| `outbox_status` | `pending`, `processing`, `processed`, `failed` |

`project` и файлы архивов появятся при реализации этапа комнат.

## 4. Словарь таблиц

| Таблица | Ключевые поля | Ключевые ограничения и индексы |
| --- | --- | --- |
| `users` | `id`, `email`, `password_hash`, `display_name`, `avatar_url`, `job_title`, `stack`, `theme`, `global_role`, `status`, `email_verified_at`, `last_login_at` | Уникальный индекс по `lower(email)`, индекс по `status`, check длины `display_name`, check темы `system/light/dark`; `DEFAULT` темы — `'dark'` (миграция `0007`) |
| `refresh_sessions` | `user_id`, `token_hash`, `expires_at`, `revoked_at`, `user_agent`, `ip` | Уникальный `token_hash`, FK на `users` с каскадным удалением, индексы по пользователю и сроку |
| `email_verification_tokens` | `user_id`, `token_hash`, `expires_at`, `used_at` | Уникальный `token_hash`, FK на `users` с каскадом |
| `password_reset_tokens` | `user_id`, `token_hash`, `expires_at`, `used_at` | Уникальный `token_hash`, FK на `users` с каскадом |
| `categories` | `parent_id`, `name`, `slug`, `description`, `sort_order`, `created_by` | Уникальный `slug`, самоссылка с `DELETE RESTRICT`, FK автора, индексы parent/sort; 7 предустановленных категорий создаются seed-миграцией `0003` |
| `tags` | `name`, `slug` | Уникальный `slug`, уникальный индекс по `lower(name)` |
| `entries` | `type`, `title`, `description`, `body_md`, `author_id`, `category_id`, `room_id`, `status`, `deleted_from_status`, `language`, `is_official_template`, `views_count`, `published_at`, `idempotency_key`, `idempotency_request_hash`, `deleted_at` | FK автора и категории с `RESTRICT`, `room_id` зарезервирован до появления таблицы комнат, check длины заголовка и описания, check неотрицательных просмотров и парности idempotency-полей, партиальный уникальный индекс `(author_id, idempotency_key)`, индексы фильтров и partial index опубликованных, GIN `pg_trgm`-индексы `entries_title_trgm_idx`/`entries_description_trgm_idx` для `ILIKE` по `q` (миграция `0008`) |
| `entry_tags` | `entry_id`, `tag_id` | Составной PK, каскадное удаление связей |
| `attachments` | `entry_id`, `file_name`, `storage_key`, `size_bytes`, `mime_type`, `checksum`, `kind`, `scan_status`, `idempotency_key`, `idempotency_request_hash` | Уникальный `storage_key`, FK на запись с каскадом, check положительного размера, check парности idempotency-полей, частичный уникальный индекс `(entry_id, idempotency_key)` |
| `comments` | `entry_id`, `author_id`, `body_md`, `status`, `deleted_at` | FK на запись и автора, индексы entry/author/status |
| `audit_logs` | `actor_id`, `action`, `target_type`, `target_id`, `metadata`, `ip`, `user_agent` | FK на пользователя с `SET NULL`, индексы actor/target/date |
| `settings` | `key`, `value`, `updated_by`, `updated_at` | PK по `key`, FK на пользователя с `SET NULL` |
| `outbox_events` | `event_type`, `aggregate_type`, `aggregate_id`, `payload`, `status`, `attempts`, `available_at`, `locked_until`, `processed_at`, `last_error` | Индексы status/available, aggregate, created_at, check неотрицательных попыток; `locked_until` — lease обработки `processing` для восстановления после падения worker (`H-06`, миграция `0009`) |
| `mail_deliveries` | `type`, `recipient`, `status`, `attempts`, `last_error`, `provider_message_id`, `last_attempt_at`, `sent_at` | Журнал доставки писем; индексы `(status, created_at)`, `recipient`, `type`; токены, ссылки и тела писем не хранятся |

## 5. Миграции

Команды из корня репозитория:

```bash
pnpm --filter @authority/api db:generate
pnpm --filter @authority/api db:migrate
pnpm --filter @authority/api test:db
```

- `db:generate` генерирует SQL-миграцию по изменениям `apps/api/src/database/schema.ts`;
- миграция `0001` добавляет профильные поля `job_title`, `stack`, `theme` и check-ограничение темы;
- миграция `0002` добавляет поля записи `room_id`, `is_official_template`, `deleted_from_status` и служебные поля идемпотентности;
- миграция `0003` добавляет идемпотентный seed семи предустановленных категорий;
- миграция `0004` добавляет идемпотентность загрузки вложений (`idempotency_key`, `idempotency_request_hash`) и частичный уникальный индекс по записи и ключу;
- миграция `0005` добавляет индекс `entries_views_count_idx` для сортировки по популярности;
- миграция `0006` добавляет таблицу `mail_deliveries` и индексы журнала доставки писем;
- миграция `0007` меняет `DEFAULT` колонки `users.theme` на `'dark'`; существующие значения, включая явный `system`, не переписываются;
- миграция `0008` включает расширение `pg_trgm` и создаёт GIN-индексы `entries_title_trgm_idx` и `entries_description_trgm_idx` для `ILIKE` в `GET /entries?q=...` (ручная SQL-миграция, см. ADR-0046);
- миграция `0009` добавляет nullable-колонку `outbox_events.locked_until` для lease обработки outbox-событий (`H-06`); существующие зависшие `processing`-строки с `NULL` восстанавливаются обработчиком автоматически;
- `db:migrate` применяет миграции к базе из `DATABASE_URL`.
- `test:db` создаёт временную базу, применяет миграции с нуля и проверяет схему.

### Стратегия отката

Миграции Drizzle являются forward-only: автоматические `down`-миграции не генерируются. Для отката используется один из способов:

- восстановление резервной копии БД, снятой до применения миграции;
- создание новой forward-миграции, которая отменяет изменение;
- для локальной среды — `pnpm infra:reset` с последующим `db:migrate`.

Перед применением миграций в stage/production необходимо снимать резервную копию и проверять миграцию на копии базы.

## 6. Проверка запросов

Интеграционный тест `test/migrations.integration-spec.ts` на временной базе:

- применяет миграции с нуля;
- проверяет набор таблиц и индексов;
- проверяет регистронезависимую уникальность email;
- проверяет ограничения длины и внешние ключи;
- проверяет запись в outbox и наличие колонки `locked_until` (миграция `0009`);
- снимает `EXPLAIN` для фильтра опубликованных записей и поиска пользователя по email и проверяет использование индексов.

## 7. Правила работы со схемой

- Изменение `schema.ts` сопровождается новой миграцией, а не ручным изменением базы.
- Секреты, пароли и токены хранятся только в виде хешей или шифротекста.
- Для удаляемых сущностей используется мягкое удаление через `deleted_at`, если это требуется сценарием.
- Email нормализуется приложением; уникальность дополнительно гарантируется индексом по `lower(email)`.
- Новые таблицы будущих модулей добавляются отдельными миграциями.
