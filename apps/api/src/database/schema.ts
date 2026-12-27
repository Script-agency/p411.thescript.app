import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

import type { MailDeliveryStatus } from '../mail/mail.types';

export const userRoleEnum = pgEnum('user_role', ['user', 'admin']);
export const userStatusEnum = pgEnum('user_status', ['active', 'blocked']);

export const entryTypeEnum = pgEnum('entry_type', ['article', 'snippet']);
export const entryStatusEnum = pgEnum('entry_status', ['draft', 'published', 'hidden', 'deleted']);

export const attachmentKindEnum = pgEnum('attachment_kind', ['image', 'file', 'archive']);
export const scanStatusEnum = pgEnum('scan_status', ['pending', 'clean', 'infected', 'failed']);
export const commentStatusEnum = pgEnum('comment_status', ['visible', 'hidden', 'deleted']);
export const outboxStatusEnum = pgEnum('outbox_status', [
  'pending',
  'processing',
  'processed',
  'failed',
]);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: varchar('email', { length: 320 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    displayName: varchar('display_name', { length: 100 }).notNull(),
    avatarUrl: text('avatar_url'),
    jobTitle: varchar('job_title', { length: 120 }),
    stack: varchar('stack', { length: 200 }),
    theme: varchar('theme', { length: 16 }).notNull().default('dark'),
    globalRole: userRoleEnum('global_role').notNull().default('user'),
    status: userStatusEnum('status').notNull().default('active'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('users_email_lower_unique').on(sql`lower(${table.email})`),
    index('users_status_idx').on(table.status),
    check(
      'users_display_name_length_check',
      sql`char_length(${table.displayName}) between 2 and 100`,
    ),
    check('users_theme_check', sql`${table.theme} in ('system', 'light', 'dark')`),
  ],
);

export const refreshSessions = pgTable(
  'refresh_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    userAgent: text('user_agent'),
    ip: varchar('ip', { length: 45 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('refresh_sessions_token_hash_unique').on(table.tokenHash),
    index('refresh_sessions_user_id_idx').on(table.userId),
    index('refresh_sessions_expires_at_idx').on(table.expiresAt),
  ],
);

export const emailVerificationTokens = pgTable(
  'email_verification_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('email_verification_tokens_token_hash_unique').on(table.tokenHash),
    index('email_verification_tokens_user_id_idx').on(table.userId),
  ],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('password_reset_tokens_token_hash_unique').on(table.tokenHash),
    index('password_reset_tokens_user_id_idx').on(table.userId),
  ],
);

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    parentId: uuid('parent_id').references((): AnyPgColumn => categories.id, {
      onDelete: 'restrict',
    }),
    name: varchar('name', { length: 120 }).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    description: text('description'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('categories_slug_unique').on(table.slug),
    index('categories_parent_id_idx').on(table.parentId),
    index('categories_sort_order_idx').on(table.sortOrder),
    check('categories_sort_order_non_negative_check', sql`${table.sortOrder} >= 0`),
  ],
);

export const tags = pgTable(
  'tags',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 50 }).notNull(),
    slug: varchar('slug', { length: 50 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('tags_slug_unique').on(table.slug),
    uniqueIndex('tags_name_lower_unique').on(sql`lower(${table.name})`),
  ],
);

export const entries = pgTable(
  'entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: entryTypeEnum('type').notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description').notNull(),
    bodyMd: text('body_md').notNull().default(''),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'restrict' }),
    roomId: uuid('room_id'),
    status: entryStatusEnum('status').notNull().default('draft'),
    deletedFromStatus: entryStatusEnum('deleted_from_status'),
    language: varchar('language', { length: 50 }),
    isOfficialTemplate: boolean('is_official_template').notNull().default(false),
    viewsCount: integer('views_count').notNull().default(0),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    idempotencyRequestHash: varchar('idempotency_request_hash', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('entries_author_id_idx').on(table.authorId),
    index('entries_category_id_idx').on(table.categoryId),
    index('entries_room_id_idx').on(table.roomId),
    index('entries_status_idx').on(table.status),
    index('entries_type_idx').on(table.type),
    index('entries_created_at_idx').on(table.createdAt),
    index('entries_updated_at_idx').on(table.updatedAt),
    index('entries_published_idx')
      .on(table.status, table.publishedAt)
      .where(sql`${table.deletedAt} is null`),
    index('entries_language_idx').on(table.language),
    index('entries_is_official_template_idx').on(table.isOfficialTemplate),
    index('entries_views_count_idx').on(table.viewsCount),
    uniqueIndex('entries_author_idempotency_key_unique')
      .on(table.authorId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    check('entries_title_length_check', sql`char_length(${table.title}) between 3 and 200`),
    check('entries_description_length_check', sql`char_length(${table.description}) <= 2000`),
    check('entries_views_count_non_negative_check', sql`${table.viewsCount} >= 0`),
    check(
      'entries_idempotency_pair_check',
      sql`(${table.idempotencyKey} is null) = (${table.idempotencyRequestHash} is null)`,
    ),
  ],
);

export const entryTags = pgTable(
  'entry_tags',
  {
    entryId: uuid('entry_id')
      .notNull()
      .references(() => entries.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.entryId, table.tagId] }),
    index('entry_tags_tag_id_idx').on(table.tagId),
  ],
);

export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => entries.id, { onDelete: 'cascade' }),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    storageKey: text('storage_key').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    mimeType: varchar('mime_type', { length: 255 }).notNull(),
    checksum: varchar('checksum', { length: 64 }).notNull(),
    kind: attachmentKindEnum('kind').notNull(),
    scanStatus: scanStatusEnum('scan_status').notNull().default('pending'),
    idempotencyKey: varchar('idempotency_key', { length: 128 }),
    idempotencyRequestHash: varchar('idempotency_request_hash', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('attachments_storage_key_unique').on(table.storageKey),
    uniqueIndex('attachments_entry_idempotency_key_unique')
      .on(table.entryId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    index('attachments_entry_id_idx').on(table.entryId),
    index('attachments_scan_status_idx').on(table.scanStatus),
    index('attachments_kind_idx').on(table.kind),
    check('attachments_size_bytes_positive_check', sql`${table.sizeBytes} > 0`),
    check(
      'attachments_idempotency_pair_check',
      sql`(${table.idempotencyKey} is null) = (${table.idempotencyRequestHash} is null)`,
    ),
  ],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => entries.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    bodyMd: text('body_md').notNull(),
    status: commentStatusEnum('status').notNull().default('visible'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('comments_entry_id_idx').on(table.entryId),
    index('comments_author_id_idx').on(table.authorId),
    index('comments_status_idx').on(table.status),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 120 }).notNull(),
    targetType: varchar('target_type', { length: 80 }),
    targetId: varchar('target_id', { length: 120 }),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    ip: varchar('ip', { length: 45 }),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_actor_id_idx').on(table.actorId),
    index('audit_logs_target_idx').on(table.targetType, table.targetId),
    index('audit_logs_created_at_idx').on(table.createdAt),
  ],
);

export const settings = pgTable('settings', {
  key: varchar('key', { length: 120 }).primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventType: varchar('event_type', { length: 120 }).notNull(),
    aggregateType: varchar('aggregate_type', { length: 80 }).notNull(),
    aggregateId: varchar('aggregate_id', { length: 120 }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: outboxStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    availableAt: timestamp('available_at', { withTimezone: true }).notNull().defaultNow(),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('outbox_events_status_available_idx').on(table.status, table.availableAt),
    index('outbox_events_aggregate_idx').on(table.aggregateType, table.aggregateId),
    index('outbox_events_created_at_idx').on(table.createdAt),
    check('outbox_events_attempts_non_negative_check', sql`${table.attempts} >= 0`),
  ],
);

export const mailDeliveries = pgTable(
  'mail_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: varchar('type', { length: 64 }).notNull(),
    recipient: varchar('recipient', { length: 320 }).notNull(),
    status: varchar('status', { length: 16 })
      .$type<MailDeliveryStatus>()
      .notNull()
      .default('queued'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    providerMessageId: varchar('provider_message_id', { length: 255 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (table) => [
    index('mail_deliveries_status_created_at_idx').on(table.status, table.createdAt),
    index('mail_deliveries_recipient_idx').on(table.recipient),
    index('mail_deliveries_type_idx').on(table.type),
  ],
);

export const databaseSchema = {
  users,
  refreshSessions,
  emailVerificationTokens,
  passwordResetTokens,
  categories,
  tags,
  entries,
  entryTags,
  attachments,
  comments,
  auditLogs,
  settings,
  outboxEvents,
  mailDeliveries,
};

export type DatabaseSchema = typeof databaseSchema;

// Keep node-postgres type inference available for future repositories without
// coupling the schema module to the NestJS infrastructure layer.
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Entry = typeof entries.$inferSelect;
export type NewEntry = typeof entries.$inferInsert;
export type Tag = typeof tags.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type MailDelivery = typeof mailDeliveries.$inferSelect;
