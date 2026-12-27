import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const databaseUrl = process.env.DATABASE_URL;
const runDbTests = process.env.RUN_DB_TESTS === '1' && Boolean(databaseUrl);

const expectedTables = [
  'attachments',
  'audit_logs',
  'categories',
  'comments',
  'email_verification_tokens',
  'entries',
  'entry_tags',
  'mail_deliveries',
  'outbox_events',
  'password_reset_tokens',
  'refresh_sessions',
  'settings',
  'tags',
  'users',
];

describe.skipIf(!runDbTests)('database migrations integration', () => {
  const databaseName = `authority_migration_test_${Date.now()}_${process.pid}`;
  let adminClient: Client;
  let testClient: Client;
  let databaseCreated = false;
  let migrationsFolder: string | undefined;

  beforeAll(async () => {
    const adminUrl = new URL(databaseUrl as string);
    adminUrl.pathname = '/postgres';

    adminClient = new Client({ connectionString: adminUrl.toString() });
    await adminClient.connect();

    await adminClient.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;

    const testUrl = new URL(databaseUrl as string);
    testUrl.pathname = `/${databaseName}`;

    testClient = new Client({ connectionString: testUrl.toString() });
    await testClient.connect();

    migrationsFolder = [
      resolve(process.cwd(), 'drizzle'),
      resolve(process.cwd(), 'apps/api/drizzle'),
    ].find((candidate) => existsSync(candidate));

    if (!migrationsFolder) {
      throw new Error('Drizzle migrations folder was not found');
    }

    await migrate(drizzle(testClient), { migrationsFolder });
  });

  afterAll(async () => {
    await testClient?.end().catch(() => undefined);

    if (databaseCreated) {
      await adminClient
        ?.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`)
        .catch(() => undefined);
    }

    await adminClient?.end().catch(() => undefined);
  });

  it('creates all MVP tables and expected indexes', async () => {
    const tables = await testClient.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
    );

    expect(tables.rows.map((row) => row.table_name)).toEqual(expectedTables);

    const indexes = await testClient.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`,
    );
    const indexNames = indexes.rows.map((row) => row.indexname);

    expect(indexNames).toEqual(
      expect.arrayContaining([
        'users_email_lower_unique',
        'entries_published_idx',
        'entries_author_idempotency_key_unique',
        'outbox_events_status_available_idx',
        'entry_tags_entry_id_tag_id_pk',
        'mail_deliveries_status_created_at_idx',
        'mail_deliveries_recipient_idx',
        'mail_deliveries_type_idx',
        'entries_title_trgm_idx',
        'entries_description_trgm_idx',
      ]),
    );
  });

  it('creates mail delivery journal rows with safe defaults', async () => {
    const result = await testClient.query<{
      id: string;
      status: string;
      attempts: number;
    }>(
      `INSERT INTO mail_deliveries (type, recipient)
       VALUES ($1, $2)
       RETURNING id, status, attempts`,
      ['email_verification', 'journal@test.example'],
    );

    expect(result.rows[0]).toMatchObject({ status: 'queued', attempts: 0 });
    expect(result.rows[0]?.id).toBeDefined();
  });

  it('seeds default categories idempotently', async () => {
    if (!migrationsFolder) {
      throw new Error('Drizzle migrations folder is missing');
    }

    const seedSql = readFileSync(
      resolve(migrationsFolder, '0003_seed_default_categories.sql'),
      'utf8',
    );
    await testClient.query(seedSql);
    await testClient.query(seedSql);

    const result = await testClient.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM categories
       WHERE slug IN (
         'frontend',
         'backend',
         'devops',
         'bazy-dannykh',
         'bezopasnost',
         'mobilnaya-razrabotka',
         'instrumenty-i-okruzhenie'
       )`,
    );

    expect(result.rows[0]?.count).toBe('7');
  });

  it('enforces case-insensitive unique email', async () => {
    await testClient.query(
      `INSERT INTO users (email, password_hash, display_name)
       VALUES ($1, $2, $3)`,
      ['Case@Test.Example', 'hash', 'Test User'],
    );

    await expect(
      testClient.query(
        `INSERT INTO users (email, password_hash, display_name)
         VALUES ($1, $2, $3)`,
        ['case@test.example', 'hash', 'Second User'],
      ),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('defaults new users to the dark theme and preserves explicit system', async () => {
    const inserted = await testClient.query<{ theme: string }>(
      `INSERT INTO users (email, password_hash, display_name)
       VALUES ($1, $2, $3)
       RETURNING theme`,
      ['theme-default@test.example', 'hash', 'Theme Default'],
    );
    expect(inserted.rows[0]?.theme).toBe('dark');

    const explicit = await testClient.query<{ theme: string }>(
      `INSERT INTO users (email, password_hash, display_name, theme)
       VALUES ($1, $2, $3, 'system')
       RETURNING theme`,
      ['theme-system@test.example', 'hash', 'Theme System'],
    );
    expect(explicit.rows[0]?.theme).toBe('system');
  });

  it('enforces entry checks and category restrict', async () => {
    const user = await testClient.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, display_name)
       VALUES ($1, $2, $3)
       RETURNING id`,
      ['checks@test.example', 'hash', 'Checks User'],
    );
    const userId = user.rows[0]?.id;

    expect(userId).toBeDefined();

    await expect(
      testClient.query(
        `INSERT INTO entries (type, title, description, body_md, author_id)
         VALUES ($1, $2, $3, $4, $5)`,
        ['article', 'ab', 'description', '', userId],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    const category = await testClient.query<{ id: string }>(
      `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
      ['Checks Backend', 'checks-backend'],
    );
    const categoryId = category.rows[0]?.id;

    await testClient.query(
      `INSERT INTO entries
         (type, title, description, body_md, author_id, category_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      ['article', 'Valid title', 'description', '', userId, categoryId],
    );

    await expect(
      testClient.query(`DELETE FROM categories WHERE id = $1`, [categoryId]),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('allows enqueueing outbox events with a processing lease column', async () => {
    const columns = await testClient.query<{ column_name: string }>(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_name = 'outbox_events' AND column_name = 'locked_until'`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual(['locked_until']);

    const result = await testClient.query<{
      id: string;
      status: string;
      locked_until: Date | null;
    }>(
      `INSERT INTO outbox_events
         (event_type, aggregate_type, aggregate_id, payload)
       VALUES ($1, $2, $3, $4)
       RETURNING id, status, locked_until`,
      ['entry.created', 'entry', '00000000-0000-0000-0000-000000000001', { entryId: 'test' }],
    );

    expect(result.rows[0]).toMatchObject({ status: 'pending', locked_until: null });
  });

  it('uses indexes for typical filters', async () => {
    await testClient.query(
      `INSERT INTO users (email, password_hash, display_name)
       SELECT 'user' || g || '@example.com', 'hash', 'User ' || g
       FROM generate_series(1, 500) AS g`,
    );
    await testClient.query(
      `INSERT INTO entries
         (type, title, description, body_md, author_id, status, published_at)
       SELECT
         'article',
         'Title ' || g,
         'Description ' || g,
         '',
         u.id,
         CASE WHEN g % 2 = 0 THEN 'published' ELSE 'draft' END::entry_status,
         now() - (g || ' minutes')::interval
       FROM generate_series(1, 2000) AS g
       JOIN users u ON u.email = 'user1@example.com'`,
    );
    await testClient.query('ANALYZE users');
    await testClient.query('ANALYZE entries');

    const entryPlan = await testClient.query<{ 'QUERY PLAN': unknown }>(
      `EXPLAIN (FORMAT JSON)
       SELECT id
       FROM entries
       WHERE status = 'published' AND deleted_at IS NULL
       ORDER BY published_at DESC
       LIMIT 20`,
    );
    expect(JSON.stringify(entryPlan.rows[0]?.['QUERY PLAN'])).toContain('entries_published_idx');

    const userPlan = await testClient.query<{ 'QUERY PLAN': unknown }>(
      `EXPLAIN (FORMAT JSON)
       SELECT id
       FROM users
       WHERE lower(email) = lower('user42@example.com')`,
    );
    expect(JSON.stringify(userPlan.rows[0]?.['QUERY PLAN'])).toContain('users_email_lower_unique');
  });
});
