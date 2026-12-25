import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { configureApp } from '../src/app.setup';
import { AUDIT_ACTIONS } from '../src/audit/audit.actions';
import { hashToken } from '../src/auth/auth.tokens';
import type { Env } from '../src/config/env.schema';
import {
  auditLogs,
  passwordResetTokens,
  refreshSessions,
  users,
  type DatabaseSchema,
} from '../src/database/schema';
import { DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import {
  MailService,
  type PasswordResetEmailPayload,
  type VerificationEmailPayload,
} from '../src/mail/mail.service';

const PASSWORD = 'StrongPass123!';

type TestUser = {
  id: string;
  email: string;
  accessToken: string;
};

const databaseName = `authority_admin_users_test_${Date.now()}_${process.pid}`;
const verificationMessages: VerificationEmailPayload[] = [];
const passwordResetMessages: PasswordResetEmailPayload[] = [];

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    verificationMessages.push(payload);
  }),
  sendPasswordResetEmail: vi.fn(async (payload: PasswordResetEmailPayload) => {
    passwordResetMessages.push(payload);
  }),
};

describe('Admin users (e2e)', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  let admin: TestUser;
  let adminClient: Client | undefined;
  let originalDatabaseUrl: string | undefined;
  let testDatabaseUrl: string | undefined;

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
    testDatabaseUrl = testUrl.toString();

    const migrationClient = new Client({ connectionString: testDatabaseUrl });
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

    process.env.DATABASE_URL = testDatabaseUrl;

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
    admin = await createUser('admin-main', { admin: true });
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
      .send({ email, password: PASSWORD, displayName: 'Admin Test' });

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

  it('lists users with search, filters, pagination and without secrets', async () => {
    const regular = await createUser('regular-list');
    const blocked = await createUser('blocked-list');
    await db.update(users).set({ status: 'blocked' }).where(eq(users.id, blocked.id));

    const list = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set(authHeader(admin))
      .query({ page: 1, pageSize: 2, sort: 'createdAt:asc' });

    expect(list.status).toBe(200);
    expect(list.body.pagination).toMatchObject({ page: 1, pageSize: 2 });
    expect(list.body.pagination.total).toBeGreaterThanOrEqual(3);
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items[0]).not.toHaveProperty('passwordHash');

    const search = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set(authHeader(admin))
      .query({ q: regular.email });

    expect(search.status).toBe(200);
    expect(search.body.items).toHaveLength(1);
    expect(search.body.items[0]).toMatchObject({ id: regular.id, email: regular.email });

    const roleFilter = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set(authHeader(admin))
      .query({ role: 'admin' });

    expect(roleFilter.status).toBe(200);
    expect(roleFilter.body.items.length).toBeGreaterThan(0);
    expect(
      (roleFilter.body.items as Array<{ globalRole: string }>).every(
        (item) => item.globalRole === 'admin',
      ),
    ).toBe(true);

    const statusFilter = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set(authHeader(admin))
      .query({ status: 'blocked' });

    expect(statusFilter.status).toBe(200);
    expect((statusFilter.body.items as Array<{ id: string }>).map((item) => item.id)).toContain(
      blocked.id,
    );

    const forbidden = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set(authHeader(regular));

    expect(forbidden.status).toBe(403);

    const unauthorized = await request(app.getHttpServer()).get('/api/v1/admin/users');
    expect(unauthorized.status).toBe(401);
  });

  it('blocks a user, revokes sessions and restores access after unblock', async () => {
    const target = await createUser('block-target');

    const blocked = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}`)
      .set(authHeader(admin))
      .send({ status: 'blocked' });

    expect(blocked.status).toBe(200);
    expect(blocked.body.status).toBe('blocked');

    const denied = await request(app.getHttpServer()).get('/api/v1/me').set(authHeader(target));

    expect(denied.status).toBe(401);

    const sessions = await db
      .select()
      .from(refreshSessions)
      .where(eq(refreshSessions.userId, target.id));

    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((session) => session.revokedAt !== null)).toBe(true);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: target.email, password: PASSWORD });

    expect(login.status).toBe(403);
    expect(login.body.code).toBe('ACCOUNT_BLOCKED');

    const blockAudit = await db
      .select()
      .from(auditLogs)
      .where(
        and(eq(auditLogs.action, AUDIT_ACTIONS.USER_BLOCKED), eq(auditLogs.targetId, target.id)),
      );

    expect(blockAudit).toHaveLength(1);
    expect(blockAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'user',
      targetId: target.id,
    });
    expect(blockAudit[0]?.metadata).toMatchObject({
      previousStatus: 'active',
      status: 'blocked',
    });

    const unblocked = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}`)
      .set(authHeader(admin))
      .send({ status: 'active' });

    expect(unblocked.status).toBe(200);
    expect(unblocked.body.status).toBe('active');

    const loginAgain = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: target.email, password: PASSWORD });

    expect(loginAgain.status).toBe(200);

    const unblockAudit = await db
      .select()
      .from(auditLogs)
      .where(
        and(eq(auditLogs.action, AUDIT_ACTIONS.USER_UNBLOCKED), eq(auditLogs.targetId, target.id)),
      );

    expect(unblockAudit).toHaveLength(1);
  });

  it('revokes all active sessions on explicit request', async () => {
    const target = await createUser('revoke-target');
    const secondLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: target.email, password: PASSWORD });

    expect(secondLogin.status).toBe(200);
    const secondToken = secondLogin.body.accessToken as string;

    const beforeRevoke = await db
      .select()
      .from(refreshSessions)
      .where(and(eq(refreshSessions.userId, target.id), isNull(refreshSessions.revokedAt)));

    expect(beforeRevoke.length).toBeGreaterThanOrEqual(2);

    const response = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}`)
      .set(authHeader(admin))
      .send({ revokeSessions: true });

    expect(response.status).toBe(200);

    const firstRequest = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set(authHeader(target));
    const secondRequest = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set({ Authorization: `Bearer ${secondToken}` });

    expect(firstRequest.status).toBe(401);
    expect(secondRequest.status).toBe(401);

    const sessions = await db
      .select()
      .from(refreshSessions)
      .where(eq(refreshSessions.userId, target.id));

    expect(sessions.every((session) => session.revokedAt !== null)).toBe(true);

    const audit = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, AUDIT_ACTIONS.USER_SESSIONS_REVOKED),
          eq(auditLogs.targetId, target.id),
        ),
      );

    expect(audit).toHaveLength(1);
    expect(
      (audit[0]?.metadata as { revokedSessions?: number }).revokedSessions,
    ).toBeGreaterThanOrEqual(2);
  });

  it('protects the last administrator and updates roles immediately', async () => {
    const selfBlock = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${admin.id}`)
      .set(authHeader(admin))
      .send({ status: 'blocked' });

    expect(selfBlock.status).toBe(409);
    expect(selfBlock.body.code).toBe('CANNOT_BLOCK_SELF');

    const selfDemote = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${admin.id}`)
      .set(authHeader(admin))
      .send({ globalRole: 'user' });

    expect(selfDemote.status).toBe(409);
    expect(selfDemote.body.code).toBe('LAST_ADMIN_PROTECTED');

    const secondAdmin = await createUser('secondary-admin');

    const promoted = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${secondAdmin.id}`)
      .set(authHeader(admin))
      .send({ globalRole: 'admin' });

    expect(promoted.status).toBe(200);
    expect(promoted.body.globalRole).toBe('admin');

    const adminAccess = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set(authHeader(secondAdmin));

    expect(adminAccess.status).toBe(200);

    const demoted = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${admin.id}`)
      .set(authHeader(secondAdmin))
      .send({ globalRole: 'user' });

    expect(demoted.status).toBe(200);
    expect(demoted.body.globalRole).toBe('user');

    const adminLostAccess = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set(authHeader(admin));

    expect(adminLostAccess.status).toBe(403);

    const lastAdminDemote = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${secondAdmin.id}`)
      .set(authHeader(secondAdmin))
      .send({ globalRole: 'user' });

    expect(lastAdminDemote.status).toBe(409);
    expect(lastAdminDemote.body.code).toBe('LAST_ADMIN_PROTECTED');

    const lastAdminBlock = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${secondAdmin.id}`)
      .set(authHeader(secondAdmin))
      .send({ status: 'blocked' });

    expect(lastAdminBlock.status).toBe(409);
    expect(lastAdminBlock.body.code).toBe('CANNOT_BLOCK_SELF');

    const restoreAdminRole = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${admin.id}`)
      .set(authHeader(secondAdmin))
      .send({ globalRole: 'admin' });

    expect(restoreAdminRole.status).toBe(200);
    expect(restoreAdminRole.body.globalRole).toBe('admin');

    const demoteSecondAdmin = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${secondAdmin.id}`)
      .set(authHeader(admin))
      .send({ globalRole: 'user' });

    expect(demoteSecondAdmin.status).toBe(200);
    expect(demoteSecondAdmin.body.globalRole).toBe('user');

    const roleAudit = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, AUDIT_ACTIONS.USER_ROLE_CHANGED));

    expect(roleAudit.length).toBeGreaterThanOrEqual(4);
    expect(roleAudit.some((event) => event.targetId === admin.id)).toBe(true);
    expect(roleAudit.some((event) => event.targetId === secondAdmin.id)).toBe(true);
  });

  it('initiates a password reset and stores only a token hash', async () => {
    const target = await createUser('reset-target');
    passwordResetMessages.length = 0;

    const response = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}`)
      .set(authHeader(admin))
      .send({ initiatePasswordReset: true });

    expect(response.status).toBe(200);

    const resetMessage = passwordResetMessages.find((message) => message.to === target.email);
    expect(resetMessage).toBeDefined();

    const tokenRows = await db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.userId, target.id));

    expect(tokenRows).toHaveLength(1);
    expect(tokenRows[0]?.tokenHash).toBe(hashToken(resetMessage?.token ?? ''));
    expect(tokenRows[0]?.tokenHash).not.toBe(resetMessage?.token);

    const audit = await db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, AUDIT_ACTIONS.USER_PASSWORD_RESET_REQUESTED),
          eq(auditLogs.targetId, target.id),
        ),
      );

    expect(audit).toHaveLength(1);

    const reset = await request(app.getHttpServer())
      .post('/api/v1/auth/password/reset')
      .send({ token: resetMessage?.token, newPassword: 'NewStrongPass123!' });

    expect(reset.status).toBe(204);

    const loginWithOldPassword = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: target.email, password: PASSWORD });

    expect(loginWithOldPassword.status).toBe(401);

    const loginWithNewPassword = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: target.email, password: 'NewStrongPass123!' });

    expect(loginWithNewPassword.status).toBe(200);
  });

  it('validates update payloads and denies non-admin updates', async () => {
    const target = await createUser('validation-target');

    const empty = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}`)
      .set(authHeader(admin))
      .send({});

    expect(empty.status).toBe(400);
    expect(empty.body.code).toBe('EMPTY_ADMIN_USER_UPDATE');

    const notFound = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${randomUUID()}`)
      .set(authHeader(admin))
      .send({ status: 'blocked' });

    expect(notFound.status).toBe(404);

    const invalid = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}`)
      .set(authHeader(admin))
      .send({ status: 'disabled' });

    expect(invalid.status).toBe(400);

    const nonAdmin = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}`)
      .set(authHeader(target))
      .send({ status: 'blocked' });

    expect(nonAdmin.status).toBe(403);

    const regularAdminTarget = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}`)
      .set(authHeader(admin))
      .send({ globalRole: 'user', status: 'active' });

    expect(regularAdminTarget.status).toBe(200);
  });
});
