import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { eq, inArray, or, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AUDIT_ACTIONS } from '../src/audit/audit.actions';
import type { Env } from '../src/config/env.schema';
import {
  auditLogs,
  comments,
  entries,
  outboxEvents,
  users,
  type DatabaseSchema,
} from '../src/database/schema';
import { DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import { MailService, type VerificationEmailPayload } from '../src/mail/mail.service';

const PASSWORD = 'StrongPass123!';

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

describe('Admin audit (e2e)', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  let admin: TestUser;
  let regular: TestUser;
  const createdUserIds: string[] = [];
  const createdEntryIds: string[] = [];
  const createdCommentIds: string[] = [];

  beforeAll(async () => {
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
    admin = await createUser('audit-admin', { admin: true });
    regular = await createUser('audit-regular');
  });

  afterAll(async () => {
    const targetIds = [...createdUserIds, ...createdEntryIds, ...createdCommentIds];

    if (createdUserIds.length > 0 || targetIds.length > 0) {
      const conditions: SQL[] = [];

      if (createdUserIds.length > 0) {
        conditions.push(inArray(auditLogs.actorId, createdUserIds));
      }

      if (targetIds.length > 0) {
        conditions.push(inArray(auditLogs.targetId, targetIds));
      }

      const auditWhere = conditions.length > 1 ? or(...conditions) : conditions[0];

      if (auditWhere) {
        await db.delete(auditLogs).where(auditWhere);
      }
    }

    if (createdEntryIds.length > 0) {
      await db.delete(comments).where(inArray(comments.entryId, createdEntryIds));
      await db.delete(outboxEvents).where(inArray(outboxEvents.aggregateId, createdEntryIds));
      await db.delete(entries).where(inArray(entries.id, createdEntryIds));
    }

    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    await removeSearchDocuments(createdEntryIds).catch(() => undefined);
    await app?.close();
  });

  async function removeSearchDocuments(entryIds: string[]): Promise<void> {
    const baseUrl = process.env.ELASTICSEARCH_URL ?? 'http://localhost:9200';

    for (const entryId of entryIds) {
      await fetch(`${baseUrl}/entries/_doc/${entryId}?refresh=true`, {
        method: 'DELETE',
      }).catch(() => undefined);
    }
  }

  async function createUser(label: string, options: { admin?: boolean } = {}): Promise<TestUser> {
    const email = `${label}-${randomUUID()}@example.com`;
    const messagesBefore = verificationMessages.length;
    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Audit Test' });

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

    createdUserIds.push(user.id);

    if (options.admin) {
      await db.update(users).set({ globalRole: 'admin' }).where(eq(users.id, user.id));
    }

    return user;
  }

  function authHeader(user: TestUser): { Authorization: string } {
    return { Authorization: `Bearer ${user.accessToken}` };
  }

  it('allows only administrators to read the audit log', async () => {
    const unauthorized = await request(app.getHttpServer()).get('/api/v1/admin/audit');
    expect(unauthorized.status).toBe(401);

    const forbidden = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(regular));
    expect(forbidden.status).toBe(403);

    const response = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin));

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.items)).toBe(true);
    expect(response.body.pagination).toMatchObject({ page: 1, pageSize: 20 });
  });

  it('filters by actor, action, target, dates and paginates', async () => {
    const target = await createUser('audit-filter-target');

    const promote = await request(app.getHttpServer())
      .patch(`/api/v1/admin/users/${target.id}`)
      .set(authHeader(admin))
      .send({ globalRole: 'admin' });

    expect(promote.status).toBe(200);

    const byAction = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ action: AUDIT_ACTIONS.USER_ROLE_CHANGED, targetId: target.id });

    expect(byAction.status).toBe(200);
    expect(byAction.body.items).toHaveLength(1);
    expect(byAction.body.items[0]).toMatchObject({
      action: AUDIT_ACTIONS.USER_ROLE_CHANGED,
      actor: { id: admin.id, email: admin.email },
      targetType: 'user',
      targetId: target.id,
      metadata: { previousRole: 'user', globalRole: 'admin' },
    });

    const byActorSearch = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ actor: admin.email, action: AUDIT_ACTIONS.USER_ROLE_CHANGED });

    expect(byActorSearch.status).toBe(200);
    expect(
      (byActorSearch.body.items as Array<{ targetId: string }>).some(
        (event) => event.targetId === target.id,
      ),
    ).toBe(true);

    const byActorId = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ actorId: admin.id, targetType: 'user', targetId: target.id });

    expect(byActorId.status).toBe(200);
    expect(byActorId.body.pagination.total).toBeGreaterThanOrEqual(1);

    const today = new Date().toISOString().slice(0, 10);
    const byDate = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ actorId: admin.id, dateFrom: today, dateTo: today });

    expect(byDate.status).toBe(200);
    expect(byDate.body.pagination.total).toBeGreaterThanOrEqual(1);

    const future = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ actorId: admin.id, dateFrom: '2099-01-01', dateTo: '2099-12-31' });

    expect(future.status).toBe(200);
    expect(future.body.pagination.total).toBe(0);

    const invalidRange = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ dateFrom: '2026-12-31', dateTo: '2026-01-01' });

    expect(invalidRange.status).toBe(400);
    expect(invalidRange.body.code).toBe('INVALID_DATE_RANGE');

    const pageOne = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ actorId: admin.id, page: 1, pageSize: 1 });

    expect(pageOne.status).toBe(200);
    expect(pageOne.body.items).toHaveLength(1);
    expect(pageOne.body.pagination.total).toBeGreaterThanOrEqual(2);
    expect(pageOne.body.pagination.totalPages).toBeGreaterThanOrEqual(2);
  });

  it('records login attempts and logout actions', async () => {
    const target = await createUser('audit-login-target');

    const failedLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: target.email, password: 'WrongPass123!' });

    expect(failedLogin.status).toBe(401);

    const failedEvents = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ actorId: target.id, action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED });

    expect(failedEvents.status).toBe(200);
    expect(failedEvents.body.items).toHaveLength(1);
    expect(failedEvents.body.items[0].metadata).toMatchObject({
      email: target.email,
      reason: 'invalid_credentials',
    });
    expect(failedEvents.body.items[0].metadata).not.toHaveProperty('password');

    const successEvents = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ actorId: target.id, action: AUDIT_ACTIONS.AUTH_LOGIN_SUCCEEDED });

    expect(successEvents.status).toBe(200);
    expect(successEvents.body.items.length).toBeGreaterThanOrEqual(1);

    const logout = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set(authHeader(target));

    expect(logout.status).toBe(204);

    const logoutEvents = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ actorId: target.id, action: AUDIT_ACTIONS.AUTH_LOGOUT });

    expect(logoutEvents.status).toBe(200);
    expect(logoutEvents.body.items).toHaveLength(1);
    expect(logoutEvents.body.items[0]).toMatchObject({
      targetType: 'session',
      metadata: {},
    });

    const secondTarget = await createUser('audit-logout-all-target');
    const logoutAll = await request(app.getHttpServer())
      .post('/api/v1/auth/logout-all')
      .set(authHeader(secondTarget));

    expect(logoutAll.status).toBe(204);

    const logoutAllEvents = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ actorId: secondTarget.id, action: AUDIT_ACTIONS.AUTH_LOGOUT_ALL });

    expect(logoutAllEvents.status).toBe(200);
    expect(logoutAllEvents.body.items).toHaveLength(1);
    expect(logoutAllEvents.body.items[0]).toMatchObject({
      targetType: 'user',
      targetId: secondTarget.id,
    });
  });

  it('records administrator moderation of entries and comments', async () => {
    const author = await createUser('audit-author');
    const commenter = await createUser('audit-commenter');
    const title = `Audit moderation ${randomUUID()}`;
    const created = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set(authHeader(author))
      .set('Idempotency-Key', randomUUID())
      .send({
        type: 'article',
        title,
        description: 'Entry for audit moderation',
        bodyMd: 'Body for audit moderation',
        tags: [],
      });

    expect(created.status).toBe(201);
    const entryId = created.body.id as string;
    createdEntryIds.push(entryId);

    const published = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/publish`)
      .set(authHeader(author));

    expect(published.status).toBe(200);

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${entryId}`)
      .set(authHeader(admin))
      .send({ title: `${title} (admin)` });

    expect(updated.status).toBe(200);

    const updatedEvents = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ action: AUDIT_ACTIONS.ENTRY_ADMIN_UPDATED, targetId: entryId });

    expect(updatedEvents.status).toBe(200);
    expect(updatedEvents.body.items).toHaveLength(1);
    expect(updatedEvents.body.items[0]).toMatchObject({
      actor: { id: admin.id },
      targetType: 'entry',
      targetId: entryId,
      metadata: { authorId: author.id, previousStatus: 'published' },
    });

    const comment = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/comments`)
      .set(authHeader(commenter))
      .send({ bodyMd: 'Comment for audit moderation' });

    expect(comment.status).toBe(201);
    const commentId = comment.body.id as string;
    createdCommentIds.push(commentId);

    const commentRemoved = await request(app.getHttpServer())
      .delete(`/api/v1/comments/${commentId}`)
      .set(authHeader(admin));

    expect(commentRemoved.status).toBe(204);

    const commentEvents = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ action: AUDIT_ACTIONS.COMMENT_ADMIN_DELETED, targetId: commentId });

    expect(commentEvents.status).toBe(200);
    expect(commentEvents.body.items).toHaveLength(1);
    expect(commentEvents.body.items[0]).toMatchObject({
      actor: { id: admin.id },
      targetType: 'comment',
      targetId: commentId,
      metadata: { entryId, authorId: commenter.id },
    });

    const removed = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entryId}`)
      .set(authHeader(admin));

    expect(removed.status).toBe(204);

    const deletedEvents = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ action: AUDIT_ACTIONS.ENTRY_ADMIN_DELETED, targetId: entryId });

    expect(deletedEvents.status).toBe(200);
    expect(deletedEvents.body.items).toHaveLength(1);
    expect(deletedEvents.body.items[0]).toMatchObject({
      actor: { id: admin.id },
      targetType: 'entry',
      targetId: entryId,
      metadata: { authorId: author.id, previousStatus: 'published' },
    });
  });

  it('does not expose deleted users as active actors', async () => {
    const removedUser = await createUser('audit-removed-actor');
    const action = AUDIT_ACTIONS.AUTH_LOGIN_SUCCEEDED;

    await db.delete(users).where(eq(users.id, removedUser.id));

    const events = await request(app.getHttpServer())
      .get('/api/v1/admin/audit')
      .set(authHeader(admin))
      .query({ targetId: removedUser.id, action });

    expect(events.status).toBe(200);
    expect(events.body.items).toHaveLength(1);
    expect(events.body.items[0].actorId).toBeNull();
    expect(events.body.items[0].actor).toBeNull();
  });
});
