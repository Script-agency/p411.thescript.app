import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { and, eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { configureApp } from '../src/app.setup';
import { AUDIT_ACTIONS } from '../src/audit/audit.actions';
import type { Env } from '../src/config/env.schema';
import { auditLogs, entries, settings, users, type DatabaseSchema } from '../src/database/schema';
import { DEFAULT_FILE_POLICY } from '../src/files/file-policy';
import { FilePolicyService } from '../src/files/file-policy.service';
import { DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import { MailService, type VerificationEmailPayload } from '../src/mail/mail.service';
import { LEGACY_FILE_POLICY_KEY, SETTINGS_KEY_PLATFORM } from '../src/settings/settings.constants';
import { SettingsService } from '../src/settings/settings.service';

const PASSWORD = 'StrongPass123!';
const databaseName = `authority_settings_test_${Date.now()}_${process.pid}`;

type TestUser = {
  id: string;
  email: string;
  accessToken: string;
};

const verificationMessages: VerificationEmailPayload[] = [];

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    verificationMessages.push(payload);
  }),
  sendPasswordResetEmail: vi.fn(async () => undefined),
};

describe('Platform settings (e2e)', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  let admin: TestUser;
  let regular: TestUser;
  let settingsService: SettingsService;
  let adminClient: Client | undefined;
  let originalDatabaseUrl: string | undefined;

  beforeAll(async () => {
    originalDatabaseUrl = process.env.DATABASE_URL;

    if (!originalDatabaseUrl) {
      throw new Error('DATABASE_URL is not configured for tests');
    }

    const adminUrl = new URL(originalDatabaseUrl);
    adminUrl.pathname = '/postgres';
    adminClient = new Client({ connectionString: adminUrl.toString() });
    await adminClient.connect();
    await adminClient.query(`CREATE DATABASE "${databaseName}"`);

    const testUrl = new URL(originalDatabaseUrl);
    testUrl.pathname = `/${databaseName}`;

    const migrationClient = new Client({ connectionString: testUrl.toString() });
    await migrationClient.connect();

    const migrationsFolder = [
      resolve(process.cwd(), 'drizzle'),
      resolve(process.cwd(), 'apps/api/drizzle'),
    ].find((candidate) => existsSync(candidate));

    if (!migrationsFolder) {
      throw new Error('Drizzle migrations folder was not found');
    }

    await migrate(drizzle(migrationClient), { migrationsFolder });
    await migrationClient.end();

    process.env.DATABASE_URL = testUrl.toString();

    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue(fakeMail)
      .compile();

    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useLogger(false);

    const config = app.get<ConfigService<Env, true>>(ConfigService);
    configureApp(app, config);
    await app.init();

    db = app.get(DRIZZLE);
    settingsService = app.get(SettingsService);
    admin = await createUser('settings-admin', { admin: true });
    regular = await createUser('settings-regular');
  });

  afterAll(async () => {
    await app?.close();

    if (originalDatabaseUrl) {
      process.env.DATABASE_URL = originalDatabaseUrl;
    } else {
      delete process.env.DATABASE_URL;
    }

    if (adminClient) {
      await adminClient
        .query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`)
        .catch(() => undefined);
      await adminClient.end().catch(() => undefined);
    }
  });

  async function createUser(label: string, options: { admin?: boolean } = {}): Promise<TestUser> {
    const email = `${label}-${randomUUID()}@example.com`;
    const messagesBefore = verificationMessages.length;
    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Settings Test' });

    expect(register.status).toBe(201);

    const verification = verificationMessages
      .slice(messagesBefore)
      .reverse()
      .find((message) => message.to === email);

    if (!verification) {
      throw new Error('Verification token is missing');
    }

    const verify = await request(app.getHttpServer())
      .post('/api/v1/auth/email/verify')
      .send({ token: verification.token });

    expect(verify.status).toBe(204);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    expect(login.status).toBe(200);

    const user: TestUser = {
      id: login.body.user.id as string,
      email,
      accessToken: login.body.accessToken as string,
    };

    if (options.admin) {
      await db.update(users).set({ globalRole: 'admin' }).where(eq(users.id, user.id));
    }

    return user;
  }

  function authHeader(user: TestUser): { Authorization: string } {
    return { Authorization: `Bearer ${user.accessToken}` };
  }

  it('reads defaults only for an administrator', async () => {
    const unauthorized = await request(app.getHttpServer()).get('/api/v1/admin/settings');
    expect(unauthorized.status).toBe(401);

    const forbidden = await request(app.getHttpServer())
      .get('/api/v1/admin/settings')
      .set(authHeader(regular));
    expect(forbidden.status).toBe(403);

    const response = await request(app.getHttpServer())
      .get('/api/v1/admin/settings')
      .set(authHeader(admin));

    expect(response.status).toBe(200);
    expect(response.body.filePolicy).toMatchObject({
      allowedExtensions: DEFAULT_FILE_POLICY.allowedExtensions,
      maxFileSizeBytes: 25 * 1024 * 1024,
      maxArchiveSizeBytes: 100 * 1024 * 1024,
    });
    expect(response.body.limits).toEqual({
      maxTagsPerEntry: 10,
      maxTagLength: 50,
      maxRoomParticipants: 200,
      maxRoomsPerUser: 20,
      restoreWindowDays: 30,
      minPasswordLength: 10,
    });

    const publicSettings = await request(app.getHttpServer()).get('/api/v1/settings/public');

    expect(publicSettings.status).toBe(200);
    expect(publicSettings.body).toEqual(response.body);
  });

  it('updates settings, invalidates cache and records an audit event', async () => {
    const update = await request(app.getHttpServer())
      .patch('/api/v1/admin/settings')
      .set(authHeader(admin))
      .send({
        limits: {
          maxTagsPerEntry: 3,
          maxTagLength: 20,
          minPasswordLength: 12,
        },
      });

    expect(update.status).toBe(200);
    expect(update.body.limits).toMatchObject({
      maxTagsPerEntry: 3,
      maxTagLength: 20,
      minPasswordLength: 12,
      maxRoomParticipants: 200,
      maxRoomsPerUser: 20,
      restoreWindowDays: 30,
    });

    const readAfterUpdate = await request(app.getHttpServer())
      .get('/api/v1/admin/settings')
      .set(authHeader(admin));

    expect(readAfterUpdate.status).toBe(200);
    expect(readAfterUpdate.body.limits).toMatchObject({
      maxTagsPerEntry: 3,
      maxTagLength: 20,
      minPasswordLength: 12,
    });

    const publicAfterUpdate = await request(app.getHttpServer()).get('/api/v1/settings/public');

    expect(publicAfterUpdate.status).toBe(200);
    expect(publicAfterUpdate.body.limits).toMatchObject({
      maxTagsPerEntry: 3,
      maxTagLength: 20,
      minPasswordLength: 12,
    });

    const auditRows = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, AUDIT_ACTIONS.SETTINGS_UPDATED),
          eq(auditLogs.targetId, SETTINGS_KEY_PLATFORM),
        ),
      );

    const lastAudit = auditRows.at(-1);
    expect(lastAudit).toMatchObject({
      actorId: admin.id,
      targetType: 'settings',
      targetId: SETTINGS_KEY_PLATFORM,
    });
    expect((lastAudit?.metadata as { changes?: string[] }).changes).toEqual(
      expect.arrayContaining([
        'limits.maxTagsPerEntry',
        'limits.maxTagLength',
        'limits.minPasswordLength',
      ]),
    );

    const emptyUpdate = await request(app.getHttpServer())
      .patch('/api/v1/admin/settings')
      .set(authHeader(admin))
      .send({});

    expect(emptyUpdate.status).toBe(400);
    expect(emptyUpdate.body.code).toBe('EMPTY_SETTINGS_UPDATE');

    const invalidValue = await request(app.getHttpServer())
      .patch('/api/v1/admin/settings')
      .set(authHeader(admin))
      .send({ limits: { maxTagsPerEntry: 0 } });

    expect(invalidValue.status).toBe(400);
    expect(invalidValue.body.code).toBe('INVALID_SETTINGS');
    expect(invalidValue.body.errors.length).toBeGreaterThan(0);

    const unknownExtension = await request(app.getHttpServer())
      .patch('/api/v1/admin/settings')
      .set(authHeader(admin))
      .send({ filePolicy: { allowedExtensions: ['exe'] } });

    expect(unknownExtension.status).toBe(400);
    expect(unknownExtension.body.code).toBe('INVALID_SETTINGS');

    const unknownField = await request(app.getHttpServer())
      .patch('/api/v1/admin/settings')
      .set(authHeader(admin))
      .send({ unknown: true });

    expect(unknownField.status).toBe(400);
    expect(unknownField.body.code).toBe('INVALID_SETTINGS');
  });

  it('applies configured limits to files, tags, passwords and restore window', async () => {
    const update = await request(app.getHttpServer())
      .patch('/api/v1/admin/settings')
      .set(authHeader(admin))
      .send({
        filePolicy: {
          maxFileSizeBytes: 1024,
          maxArchiveSizeBytes: 2048,
        },
        limits: {
          maxTagsPerEntry: 3,
          maxTagLength: 10,
          minPasswordLength: 12,
          restoreWindowDays: 7,
        },
      });

    expect(update.status).toBe(200);

    const policy = await app.get(FilePolicyService).getPolicy();
    expect(policy.maxFileSizeBytes).toBe(1024);
    expect(policy.maxArchiveSizeBytes).toBe(2048);

    const shortPassword = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `settings-short-${randomUUID()}@example.com`,
        password: 'Abcdef1234',
        displayName: 'Short Password',
      });

    expect(shortPassword.status).toBe(400);
    expect(shortPassword.body.code).toBe('VALIDATION_ERROR');
    expect(shortPassword.body.errors).toEqual(
      expect.arrayContaining(['Password must be at least 12 characters']),
    );

    const validPassword = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `settings-valid-${randomUUID()}@example.com`,
        password: 'Abcdef123456',
        displayName: 'Valid Password',
      });

    expect(validPassword.status).toBe(201);

    const tooManyTags = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set(authHeader(admin))
      .set('Idempotency-Key', randomUUID())
      .send({
        type: 'article',
        title: 'Settings tags limit',
        description: 'Too many tags',
        bodyMd: 'Body',
        tags: ['one', 'two', 'three', 'four'],
      });

    expect(tooManyTags.status).toBe(400);
    expect(tooManyTags.body.code).toBe('TAG_LIMIT_EXCEEDED');

    const tooLongTag = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set(authHeader(admin))
      .set('Idempotency-Key', randomUUID())
      .send({
        type: 'article',
        title: 'Settings tag length',
        description: 'Tag is too long',
        bodyMd: 'Body',
        tags: ['12345678901'],
      });

    expect(tooLongTag.status).toBe(400);
    expect(tooLongTag.body.code).toBe('TAG_TOO_LONG');

    const created = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set(authHeader(admin))
      .set('Idempotency-Key', randomUUID())
      .send({
        type: 'article',
        title: 'Settings restore window',
        description: 'Restore window',
        bodyMd: 'Body',
        tags: ['one', 'two', 'three'],
      });

    expect(created.status).toBe(201);
    expect(created.body.tags).toHaveLength(3);
    const entryId = created.body.id as string;
    const tagId = created.body.tags[0].id as string;

    const renameTooLong = await request(app.getHttpServer())
      .patch(`/api/v1/admin/tags/${tagId}`)
      .set(authHeader(admin))
      .send({ name: '12345678901' });

    expect(renameTooLong.status).toBe(400);
    expect(renameTooLong.body.code).toBe('TAG_TOO_LONG');

    const published = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/publish`)
      .set(authHeader(admin));

    expect(published.status).toBe(200);

    const removed = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entryId}`)
      .set(authHeader(admin));

    expect(removed.status).toBe(204);

    const afterDelete = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entryId}`)
      .set(authHeader(admin));

    expect(afterDelete.status).toBe(200);
    const deletedAt = new Date(afterDelete.body.deletedAt as string).getTime();
    const restoreUntil = new Date(afterDelete.body.restoreUntil as string).getTime();

    expect(restoreUntil - deletedAt).toBe(7 * 24 * 60 * 60 * 1000);

    await db
      .update(entries)
      .set({ deletedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
      .where(eq(entries.id, entryId));

    const expiredRestore = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/restore`)
      .set(authHeader(admin));

    expect(expiredRestore.status).toBe(410);
    expect(expiredRestore.body.code).toBe('ENTRY_RESTORE_WINDOW_EXPIRED');
  });

  it('migrates legacy file_policy and seeds the platform row', async () => {
    await db.delete(settings).where(eq(settings.key, SETTINGS_KEY_PLATFORM));
    await db
      .insert(settings)
      .values({ key: LEGACY_FILE_POLICY_KEY, value: { allowedExtensions: ['png'] } })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: { allowedExtensions: ['png'] } },
      });

    await settingsService.onModuleInit();

    const rows = await db.select().from(settings);
    const platform = rows.find((row) => row.key === SETTINGS_KEY_PLATFORM);
    const legacy = rows.find((row) => row.key === LEGACY_FILE_POLICY_KEY);

    expect(platform).toBeDefined();
    expect(legacy).toBeUndefined();
    expect(platform?.value).toMatchObject({
      filePolicy: {
        allowedExtensions: ['.png'],
        maxFileSizeBytes: 25 * 1024 * 1024,
        maxArchiveSizeBytes: 100 * 1024 * 1024,
      },
      limits: {
        maxTagsPerEntry: 10,
        maxTagLength: 50,
        maxRoomParticipants: 200,
        maxRoomsPerUser: 20,
        restoreWindowDays: 30,
        minPasswordLength: 10,
      },
    });
  });
});
