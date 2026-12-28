import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { and, eq, inArray, or, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AUDIT_ACTIONS } from '../src/audit/audit.actions';
import type { Env } from '../src/config/env.schema';
import {
  auditLogs,
  categories,
  entries,
  outboxEvents,
  tags,
  users,
  type DatabaseSchema,
} from '../src/database/schema';
import { DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import { MailService, type VerificationEmailPayload } from '../src/mail/mail.service';

const PASSWORD = 'StrongPass123!';
const TEST_USER_AGENT = 'entries-e2e-agent';

const verificationMessages: VerificationEmailPayload[] = [];

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    verificationMessages.push(payload);
  }),
};

type TestUser = {
  id: string;
  email: string;
  accessToken: string;
};

type EntryBody = {
  id: string;
  status: string;
  title: string;
  bodyMd: string;
  tags: Array<{ id: string; name: string; slug: string }>;
};

describe('Entries CRUD (e2e)', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  const createdUserIds: string[] = [];
  const createdCategoryIds: string[] = [];
  const createdTagIds = new Set<string>();
  const createdEntryIds = new Set<string>();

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
  });

  afterAll(async () => {
    const entryIds = [...createdEntryIds];
    const targetIds = [...entryIds];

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

    if (entryIds.length > 0) {
      await db.delete(outboxEvents).where(inArray(outboxEvents.aggregateId, entryIds));
    }

    if (createdUserIds.length > 0) {
      await db.delete(entries).where(inArray(entries.authorId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    if (createdCategoryIds.length > 0) {
      await db.delete(categories).where(inArray(categories.id, createdCategoryIds));
    }

    if (createdTagIds.size > 0) {
      await db.delete(tags).where(inArray(tags.id, [...createdTagIds]));
    }

    await app?.close();
  });

  function collectTags(response: { body?: unknown }): void {
    const body = response.body as { tags?: Array<{ id: string }> } | undefined;

    for (const tag of body?.tags ?? []) {
      createdTagIds.add(tag.id);
    }
  }

  async function createUser(label: string): Promise<TestUser> {
    verificationMessages.length = 0;
    const email = `${label}-${randomUUID()}@example.com`;

    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Entries Test' });

    expect(register.status).toBe(201);

    const token = verificationMessages.at(-1)?.token;

    if (!token) {
      throw new Error('Verification token is missing');
    }

    const verify = await request(app.getHttpServer())
      .post('/api/v1/auth/email/verify')
      .send({ token });

    expect(verify.status).toBe(204);

    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    expect(login.status).toBe(200);

    const user = {
      id: login.body.user.id as string,
      email,
      accessToken: login.body.accessToken as string,
    };

    createdUserIds.push(user.id);

    return user;
  }

  async function createAdmin(label: string): Promise<TestUser> {
    const user = await createUser(label);
    await db.update(users).set({ globalRole: 'admin' }).where(eq(users.id, user.id));

    return user;
  }

  async function createCategory(name: string): Promise<{ id: string; slug: string }> {
    const slug = `entries-test-${randomUUID()}`;
    const [category] = await db
      .insert(categories)
      .values({ name, slug })
      .returning({ id: categories.id, slug: categories.slug });

    if (!category) {
      throw new Error('Category was not created');
    }

    createdCategoryIds.push(category.id);

    return category;
  }

  async function createEntry(
    user: TestUser,
    overrides: Record<string, unknown> = {},
    idempotencyKey: string = randomUUID(),
  ): Promise<EntryBody> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .send({
        type: 'article',
        title: 'Entry title',
        description: 'Entry description',
        bodyMd: '# Entry body',
        ...overrides,
      });

    expect(response.status).toBe(201);
    collectTags(response);
    const created = response.body as EntryBody;
    createdEntryIds.add(created.id);

    return created;
  }

  async function auditEventsFor(
    targetId: string,
    action: string,
  ): Promise<Array<typeof auditLogs.$inferSelect>> {
    return db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.targetId, targetId), eq(auditLogs.action, action)));
  }

  async function outboxEventsFor(
    entryId: string,
    eventType: string,
  ): Promise<Array<typeof outboxEvents.$inferSelect>> {
    return db
      .select()
      .from(outboxEvents)
      .where(and(eq(outboxEvents.aggregateId, entryId), eq(outboxEvents.eventType, eventType)));
  }

  async function publishEntry(user: TestUser, entryId: string): Promise<void> {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/publish`)
      .set('Authorization', `Bearer ${user.accessToken}`);

    expect(response.status).toBe(200);
  }

  function requestExport(entryId: string, user: TestUser | null = null) {
    const httpRequest = request(app.getHttpServer()).get(
      `/api/v1/entries/${entryId}/export/markdown`,
    );

    return user ? httpRequest.set('Authorization', `Bearer ${user.accessToken}`) : httpRequest;
  }

  it('creates drafts idempotently and validates the header', async () => {
    const author = await createUser('entry-owner');
    const title = `Idempotent ${randomUUID()}`;
    const payload = {
      type: 'article',
      title,
      description: 'Idempotent description',
      bodyMd: '# Idempotent',
      language: 'typescript',
      tags: ['Node JS', 'node js'],
    };
    const key = randomUUID();

    const missingKey = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send(payload);

    expect(missingKey.status).toBe(400);
    expect(missingKey.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const missingAuth = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Idempotency-Key', key)
      .send(payload);

    expect(missingAuth.status).toBe(401);

    const created = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('Idempotency-Key', key)
      .send(payload);

    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: 'draft',
      title,
      description: 'Idempotent description',
      bodyMd: '# Idempotent',
      language: 'typescript',
      roomId: null,
      isOfficialTemplate: false,
      publishedAt: null,
    });
    expect(created.body.tags).toHaveLength(1);
    expect(created.body.tags[0]).toMatchObject({ name: 'node js' });
    collectTags(created);

    const repeated = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('Idempotency-Key', key)
      .send(payload);

    expect(repeated.status).toBe(201);
    expect(repeated.body.id).toBe(created.body.id);

    const reused = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('Idempotency-Key', key)
      .send({ ...payload, title: `${title} changed` });

    expect(reused.status).toBe(409);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const reusedWithChangedBody = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('Idempotency-Key', key)
      .send({ ...payload, bodyMd: '# Changed body' });

    expect(reusedWithChangedBody.status).toBe(409);
    expect(reusedWithChangedBody.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const rows = await db.select({ id: entries.id }).from(entries).where(eq(entries.title, title));

    expect(rows).toHaveLength(1);
  });

  it('hides drafts from guests and enforces ownership', async () => {
    const author = await createUser('draft-author');
    const other = await createUser('draft-other');
    const title = `Draft ${randomUUID()}`;
    const entry = await createEntry(author, { title });

    const guest = await request(app.getHttpServer()).get(`/api/v1/entries/${entry.id}`);
    expect(guest.status).toBe(404);

    const anonymousList = await request(app.getHttpServer())
      .get('/api/v1/entries')
      .query({ q: title });
    expect(anonymousList.status).toBe(200);
    expect(anonymousList.body.items).toHaveLength(0);

    const otherGet = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherGet.status).toBe(404);

    const ownerGet = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(ownerGet.status).toBe(200);
    expect(ownerGet.body.status).toBe('draft');

    const otherPatch = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ title: 'Hacked title' });
    expect(otherPatch.status).toBe(404);
    expect(otherPatch.body.code).toBe('ENTRY_NOT_FOUND');

    const otherDelete = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherDelete.status).toBe(404);

    const otherPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/publish`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherPublish.status).toBe(404);

    const otherUnpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unpublish`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherUnpublish.status).toBe(404);

    const otherRestore = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/restore`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherRestore.status).toBe(404);

    const directStatus = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ status: 'published' });
    expect(directStatus.status).toBe(400);

    const emptyUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({});
    expect(emptyUpdate.status).toBe(400);
    expect(emptyUpdate.body.code).toBe('EMPTY_ENTRY_UPDATE');

    const invalidCategory = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ categoryId: randomUUID() });
    expect(invalidCategory.status).toBe(400);
    expect(invalidCategory.body.code).toBe('INVALID_CATEGORY');
  });

  it('serializes concurrent status transitions without duplicate outbox events', async () => {
    const author = await createUser('transition-race-author');
    const entry = await createEntry(author, { title: `Race ${randomUUID()}` });

    const results = await Promise.all([
      request(app.getHttpServer())
        .post(`/api/v1/entries/${entry.id}/publish`)
        .set('Authorization', `Bearer ${author.accessToken}`),
      request(app.getHttpServer())
        .post(`/api/v1/entries/${entry.id}/publish`)
        .set('Authorization', `Bearer ${author.accessToken}`),
    ]);

    expect(results.map((response) => response.status)).toEqual([200, 200]);
    expect(await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_PUBLISHED)).toHaveLength(1);
    expect(await outboxEventsFor(entry.id, 'entry.published')).toHaveLength(1);
  });

  it('publishes entries and lists them with pagination and filters', async () => {
    const author = await createUser('list-author');
    const category = await createCategory('Entries list category');
    const tag = `list-tag-${randomUUID().slice(0, 8)}`;
    const shared = {
      categoryId: category.id,
      tags: [tag],
      language: 'typescript',
    };
    const first = await createEntry(author, {
      ...shared,
      title: `Published article ${randomUUID()}`,
      type: 'article',
    });
    const second = await createEntry(author, {
      ...shared,
      title: `Published snippet ${randomUUID()}`,
      type: 'snippet',
    });
    const draft = await createEntry(author, {
      ...shared,
      title: `Draft ${randomUUID()}`,
      type: 'article',
    });

    await publishEntry(author, first.id);
    await publishEntry(author, second.id);

    const published = await request(app.getHttpServer()).get(`/api/v1/entries/${first.id}`);
    expect(published.status).toBe(200);
    expect(published.body.status).toBe('published');
    expect(published.body.publishedAt).toEqual(expect.any(String));

    const publishedAudit = await auditEventsFor(first.id, AUDIT_ACTIONS.ENTRY_PUBLISHED);
    expect(publishedAudit).toHaveLength(1);
    expect(publishedAudit[0]).toMatchObject({
      actorId: author.id,
      targetType: 'entry',
      targetId: first.id,
      metadata: {
        authorId: author.id,
        previousStatus: 'draft',
        status: 'published',
      },
    });
    expect(await outboxEventsFor(first.id, 'entry.published')).toHaveLength(1);

    const repeatedPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${first.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(repeatedPublish.status).toBe(200);
    expect(repeatedPublish.body.id).toBe(first.id);

    // Publishing an already published entry is an idempotent no-op.
    expect(await auditEventsFor(first.id, AUDIT_ACTIONS.ENTRY_PUBLISHED)).toHaveLength(1);
    expect(await outboxEventsFor(first.id, 'entry.published')).toHaveLength(1);

    const tagSlug = published.body.tags[0]?.slug as string;
    const page = await request(app.getHttpServer()).get('/api/v1/entries').query({
      tag: tagSlug,
      page: 1,
      pageSize: 1,
      sort: 'createdAt:asc',
    });

    expect(page.status).toBe(200);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.pagination).toEqual({
      page: 1,
      pageSize: 1,
      total: 2,
      totalPages: 2,
    });
    expect(page.body.items[0].tags[0].slug).toBe(tagSlug);

    const categoryPage = await request(app.getHttpServer())
      .get('/api/v1/entries')
      .query({ categoryId: category.id });
    expect(categoryPage.body.items).toHaveLength(2);
    expect(categoryPage.body.items.every((item: { id: string }) => item.id !== draft.id)).toBe(
      true,
    );

    const snippetPage = await request(app.getHttpServer())
      .get('/api/v1/entries')
      .query({ tag: tagSlug, type: 'snippet' });
    expect(snippetPage.body.items).toHaveLength(1);
    expect(snippetPage.body.items[0].id).toBe(second.id);

    const searchPage = await request(app.getHttpServer())
      .get('/api/v1/entries')
      .query({ q: first.title });
    expect(searchPage.body.items).toHaveLength(1);
    expect(searchPage.body.items[0].id).toBe(first.id);

    const invalidPageSize = await request(app.getHttpServer())
      .get('/api/v1/entries')
      .query({ pageSize: 101 });
    expect(invalidPageSize.status).toBe(400);
  });

  it('updates fields and replaces tags', async () => {
    const author = await createUser('update-author');
    const category = await createCategory('Entries update category');
    const entry = await createEntry(author, {
      categoryId: category.id,
      language: 'typescript',
      tags: ['old tag'],
    });

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({
        title: 'Updated title',
        description: 'Updated description',
        bodyMd: '## Updated body',
        categoryId: null,
        language: null,
        tags: ['New Tag', 'new tag'],
      });

    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      title: 'Updated title',
      description: 'Updated description',
      bodyMd: '## Updated body',
      categoryId: null,
      language: null,
    });
    expect(updated.body.tags).toHaveLength(1);
    expect(updated.body.tags[0]).toMatchObject({ name: 'new tag' });
    collectTags(updated);

    const clearedTags = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ tags: [] });

    expect(clearedTags.status).toBe(200);
    expect(clearedTags.body.tags).toEqual([]);
  });

  it('allows an administrator to manage only public entries', async () => {
    const author = await createUser('admin-target');
    const admin = await createUser('entry-admin');
    await db.update(users).set({ globalRole: 'admin' }).where(eq(users.id, admin.id));
    const draft = await createEntry(author, { title: `Private draft ${randomUUID()}` });

    const adminDraftGet = await request(app.getHttpServer())
      .get(`/api/v1/entries/${draft.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDraftGet.status).toBe(404);

    const adminDraftPatch = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${draft.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ title: 'Admin draft edit' });
    expect(adminDraftPatch.status).toBe(404);
    expect(adminDraftPatch.body.code).toBe('ENTRY_NOT_FOUND');

    const adminDraftPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${draft.id}/publish`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDraftPublish.status).toBe(404);

    const adminDraftUnpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${draft.id}/unpublish`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDraftUnpublish.status).toBe(404);

    const adminDraftHide = await request(app.getHttpServer())
      .post(`/api/v1/entries/${draft.id}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDraftHide.status).toBe(404);

    const adminDraftDelete = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${draft.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDraftDelete.status).toBe(404);

    await publishEntry(author, draft.id);

    const adminPublishedGet = await request(app.getHttpServer())
      .get(`/api/v1/entries/${draft.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminPublishedGet.status).toBe(200);

    const adminPublishedPatch = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${draft.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ title: 'Admin public edit' });
    expect(adminPublishedPatch.status).toBe(200);
    expect(adminPublishedPatch.body.title).toBe('Admin public edit');

    const adminDelete = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${draft.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDelete.status).toBe(204);

    const adminDeletedAudit = await auditEventsFor(draft.id, AUDIT_ACTIONS.ENTRY_ADMIN_DELETED);
    expect(adminDeletedAudit).toHaveLength(1);
    expect(adminDeletedAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'entry',
      metadata: { authorId: author.id, previousStatus: 'published' },
    });
    expect(await auditEventsFor(draft.id, AUDIT_ACTIONS.ENTRY_DELETED)).toHaveLength(0);

    const adminRestore = await request(app.getHttpServer())
      .post(`/api/v1/entries/${draft.id}/restore`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminRestore.status).toBe(200);
    expect(adminRestore.body.status).toBe('published');

    const adminRestoredAudit = await auditEventsFor(draft.id, AUDIT_ACTIONS.ENTRY_ADMIN_RESTORED);
    expect(adminRestoredAudit).toHaveLength(1);
    expect(adminRestoredAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'entry',
      metadata: { authorId: author.id, restoredStatus: 'published' },
    });
    expect(await auditEventsFor(draft.id, AUDIT_ACTIONS.ENTRY_RESTORED)).toHaveLength(0);
  });

  it('unpublishes and republishes entries with author-only access, audit and outbox', async () => {
    const author = await createUser('unpublish-author');
    const other = await createUser('unpublish-other');
    const admin = await createUser('unpublish-admin');
    await db.update(users).set({ globalRole: 'admin' }).where(eq(users.id, admin.id));
    const entry = await createEntry(author, { title: `Unpublish ${randomUUID()}` });

    const draftUnpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unpublish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(draftUnpublish.status).toBe(200);
    expect(draftUnpublish.body.status).toBe('draft');
    expect(await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_UNPUBLISHED)).toHaveLength(0);
    expect(await outboxEventsFor(entry.id, 'entry.unpublished')).toHaveLength(0);

    const anonymous = await request(app.getHttpServer()).post(
      `/api/v1/entries/${entry.id}/unpublish`,
    );
    expect(anonymous.status).toBe(401);

    await publishEntry(author, entry.id);

    const otherUnpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unpublish`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherUnpublish.status).toBe(403);
    expect(otherUnpublish.body.code).toBe('FORBIDDEN');

    const adminUnpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unpublish`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminUnpublish.status).toBe(403);
    expect(await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_UNPUBLISHED)).toHaveLength(0);

    const unpublished = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unpublish`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(unpublished.status).toBe(200);
    expect(unpublished.body).toMatchObject({ status: 'draft', publishedAt: null });

    const unpublishAudit = await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_UNPUBLISHED);
    expect(unpublishAudit).toHaveLength(1);
    expect(unpublishAudit[0]).toMatchObject({
      actorId: author.id,
      targetType: 'entry',
      targetId: entry.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        authorId: author.id,
        previousStatus: 'published',
        status: 'draft',
      },
    });
    const unpublishedOutbox = await outboxEventsFor(entry.id, 'entry.unpublished');
    expect(unpublishedOutbox).toHaveLength(1);
    expect(unpublishedOutbox[0]?.payload).toMatchObject({ entryId: entry.id });

    const guestGet = await request(app.getHttpServer()).get(`/api/v1/entries/${entry.id}`);
    expect(guestGet.status).toBe(404);

    await publishEntry(author, entry.id);
    const hidden = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(hidden.status).toBe(200);
    expect(hidden.body.status).toBe('hidden');

    const hiddenUnpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unpublish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(hiddenUnpublish.status).toBe(409);
    expect(hiddenUnpublish.body.code).toBe('ENTRY_NOT_PUBLISHED');

    const hiddenPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(hiddenPublish.status).toBe(409);
    expect(hiddenPublish.body.code).toBe('ENTRY_NOT_PUBLISHABLE');

    const unhidden = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unhide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(unhidden.status).toBe(200);
    expect(unhidden.body.status).toBe('published');

    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleted.status).toBe(204);

    const deletedUnpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unpublish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deletedUnpublish.status).toBe(409);
    expect(deletedUnpublish.body.code).toBe('ENTRY_DELETED');

    const deletedPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deletedPublish.status).toBe(409);
    expect(deletedPublish.body.code).toBe('ENTRY_DELETED');

    expect(await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_UNPUBLISHED)).toHaveLength(1);
    expect(await outboxEventsFor(entry.id, 'entry.unpublished')).toHaveLength(1);
  });

  it('hides and unhides public entries as administrator with audit and outbox', async () => {
    const author = await createUser('hide-author');
    const admin = await createUser('hide-admin');
    await db.update(users).set({ globalRole: 'admin' }).where(eq(users.id, admin.id));
    const entry = await createEntry(author, { title: `Hide ${randomUUID()}` });
    await publishEntry(author, entry.id);

    const anonymousHide = await request(app.getHttpServer()).post(
      `/api/v1/entries/${entry.id}/hide`,
    );
    expect(anonymousHide.status).toBe(401);

    const authorHide = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/hide`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(authorHide.status).toBe(403);

    const authorUnhide = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unhide`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(authorUnhide.status).toBe(403);

    const hidden = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(hidden.status).toBe(200);
    expect(hidden.body.status).toBe('hidden');
    expect(hidden.body.publishedAt).toEqual(expect.any(String));

    const hideAudit = await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_ADMIN_HIDDEN);
    expect(hideAudit).toHaveLength(1);
    expect(hideAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'entry',
      targetId: entry.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        authorId: author.id,
        previousStatus: 'published',
        status: 'hidden',
      },
    });
    expect(await outboxEventsFor(entry.id, 'entry.hidden')).toHaveLength(1);

    const guestHidden = await request(app.getHttpServer()).get(`/api/v1/entries/${entry.id}`);
    expect(guestHidden.status).toBe(404);

    const authorHidden = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(authorHidden.status).toBe(200);
    expect(authorHidden.body.status).toBe('hidden');

    const adminHidden = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminHidden.status).toBe(200);

    const repeatedHide = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(repeatedHide.status).toBe(200);
    expect(repeatedHide.body.status).toBe('hidden');
    expect(await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_ADMIN_HIDDEN)).toHaveLength(1);
    expect(await outboxEventsFor(entry.id, 'entry.hidden')).toHaveLength(1);

    const unhidden = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unhide`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(unhidden.status).toBe(200);
    expect(unhidden.body.status).toBe('published');
    expect(unhidden.body.publishedAt).toBe(hidden.body.publishedAt);

    const unhideAudit = await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_ADMIN_UNHIDDEN);
    expect(unhideAudit).toHaveLength(1);
    expect(unhideAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'entry',
      targetId: entry.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        authorId: author.id,
        previousStatus: 'hidden',
        status: 'published',
      },
    });
    expect(await outboxEventsFor(entry.id, 'entry.unhidden')).toHaveLength(1);

    const repeatedUnhide = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/unhide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(repeatedUnhide.status).toBe(409);
    expect(repeatedUnhide.body.code).toBe('ENTRY_NOT_HIDDEN');

    const adminDraft = await createEntry(admin, { title: `Admin draft ${randomUUID()}` });
    const hideOwnDraft = await request(app.getHttpServer())
      .post(`/api/v1/entries/${adminDraft.id}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(hideOwnDraft.status).toBe(409);
    expect(hideOwnDraft.body.code).toBe('ENTRY_NOT_HIDEABLE');

    const deletedPublic = await createEntry(author, { title: `Deleted public ${randomUUID()}` });
    await publishEntry(author, deletedPublic.id);
    const deletePublic = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${deletedPublic.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deletePublic.status).toBe(204);

    const hideDeleted = await request(app.getHttpServer())
      .post(`/api/v1/entries/${deletedPublic.id}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(hideDeleted.status).toBe(409);
    expect(hideDeleted.body.code).toBe('ENTRY_NOT_HIDEABLE');

    const unhideDeleted = await request(app.getHttpServer())
      .post(`/api/v1/entries/${deletedPublic.id}/unhide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(unhideDeleted.status).toBe(409);
    expect(unhideDeleted.body.code).toBe('ENTRY_NOT_HIDDEN');

    const deletedDraft = await createEntry(author, { title: `Deleted draft ${randomUUID()}` });
    const deleteDraft = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${deletedDraft.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleteDraft.status).toBe(204);
    const hideDeletedDraft = await request(app.getHttpServer())
      .post(`/api/v1/entries/${deletedDraft.id}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(hideDeletedDraft.status).toBe(404);
  });

  it('returns 404 for inaccessible entries and 403 for viewable ones it cannot manage', async () => {
    const author = await createUser('idor-author');
    const other = await createUser('idor-other');
    const admin = await createUser('idor-admin');
    await db.update(users).set({ globalRole: 'admin' }).where(eq(users.id, admin.id));

    const draft = await createEntry(author, { title: `IDOR draft ${randomUUID()}` });
    const published = await createEntry(author, { title: `IDOR public ${randomUUID()}` });
    await publishEntry(author, published.id);
    const deletedDraft = await createEntry(author, { title: `IDOR deleted draft ${randomUUID()}` });
    const deleteDeletedDraft = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${deletedDraft.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleteDeletedDraft.status).toBe(204);
    const roomEntry = await createEntry(author, { title: `IDOR room ${randomUUID()}` });
    await publishEntry(author, roomEntry.id);
    await db.update(entries).set({ roomId: randomUUID() }).where(eq(entries.id, roomEntry.id));

    // Viewable-but-not-manageable public entry keeps returning 403.
    const otherPatch = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${published.id}`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ title: 'Hacked public title' });
    expect(otherPatch.status).toBe(403);
    const otherDelete = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${published.id}`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherDelete.status).toBe(403);
    const otherPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${published.id}/publish`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherPublish.status).toBe(403);
    const otherUnpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${published.id}/unpublish`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherUnpublish.status).toBe(403);
    const otherRestore = await request(app.getHttpServer())
      .post(`/api/v1/entries/${published.id}/restore`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherRestore.status).toBe(403);
    const adminPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${published.id}/publish`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminPublish.status).toBe(403);
    const adminUnpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${published.id}/unpublish`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminUnpublish.status).toBe(403);

    // Inaccessible entries must look like they do not exist.
    for (const entry of [draft, deletedDraft, roomEntry]) {
      for (const user of [other, admin]) {
        const get = await request(app.getHttpServer())
          .get(`/api/v1/entries/${entry.id}`)
          .set('Authorization', `Bearer ${user.accessToken}`);
        expect(get.status).toBe(404);
        expect(get.body.code).toBe('ENTRY_NOT_FOUND');

        const patch = await request(app.getHttpServer())
          .patch(`/api/v1/entries/${entry.id}`)
          .set('Authorization', `Bearer ${user.accessToken}`)
          .send({ title: 'Unauthorized edit' });
        expect(patch.status).toBe(404);

        const remove = await request(app.getHttpServer())
          .delete(`/api/v1/entries/${entry.id}`)
          .set('Authorization', `Bearer ${user.accessToken}`);
        expect(remove.status).toBe(404);

        const publish = await request(app.getHttpServer())
          .post(`/api/v1/entries/${entry.id}/publish`)
          .set('Authorization', `Bearer ${user.accessToken}`);
        expect(publish.status).toBe(404);

        const unpublish = await request(app.getHttpServer())
          .post(`/api/v1/entries/${entry.id}/unpublish`)
          .set('Authorization', `Bearer ${user.accessToken}`);
        expect(unpublish.status).toBe(404);

        const restore = await request(app.getHttpServer())
          .post(`/api/v1/entries/${entry.id}/restore`)
          .set('Authorization', `Bearer ${user.accessToken}`);
        expect(restore.status).toBe(404);

        const hide = await request(app.getHttpServer())
          .post(`/api/v1/entries/${entry.id}/hide`)
          .set('Authorization', `Bearer ${user.accessToken}`);
        expect(hide.status).toBe(user.id === admin.id ? 404 : 403);

        const unhide = await request(app.getHttpServer())
          .post(`/api/v1/entries/${entry.id}/unhide`)
          .set('Authorization', `Bearer ${user.accessToken}`);
        expect(unhide.status).toBe(user.id === admin.id ? 404 : 403);
      }
    }

    // The author still owns the room-scoped entry.
    const authorRoom = await request(app.getHttpServer())
      .get(`/api/v1/entries/${roomEntry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(authorRoom.status).toBe(200);
    expect(authorRoom.body.roomId).toEqual(expect.any(String));

    // An administrator's own room-scoped entry is visible as an author, but
    // hide/unhide moderation remains restricted to public knowledge entries.
    const adminRoomEntry = await createEntry(admin, { title: `Admin room ${randomUUID()}` });
    await publishEntry(admin, adminRoomEntry.id);
    await db.update(entries).set({ roomId: randomUUID() }).where(eq(entries.id, adminRoomEntry.id));

    const adminOwnRoom = await request(app.getHttpServer())
      .get(`/api/v1/entries/${adminRoomEntry.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminOwnRoom.status).toBe(200);

    const adminOwnRoomHide = await request(app.getHttpServer())
      .post(`/api/v1/entries/${adminRoomEntry.id}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminOwnRoomHide.status).toBe(409);
    expect(adminOwnRoomHide.body.code).toBe('ENTRY_NOT_HIDEABLE');

    const adminOwnRoomUnhide = await request(app.getHttpServer())
      .post(`/api/v1/entries/${adminRoomEntry.id}/unhide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminOwnRoomUnhide.status).toBe(409);
    expect(adminOwnRoomUnhide.body.code).toBe('ENTRY_NOT_HIDDEN');
  });

  it('lists only the current user entries with status and type filters', async () => {
    const author = await createUser('my-entries-author');
    const guest = await createUser('my-entries-other');
    const category = await createCategory('My entries category');
    const draft = await createEntry(author, {
      title: `My draft ${randomUUID()}`,
      categoryId: category.id,
    });
    const published = await createEntry(author, {
      title: `My snippet ${randomUUID()}`,
      type: 'snippet',
    });
    const deleted = await createEntry(author, {
      title: `My deleted ${randomUUID()}`,
      type: 'article',
    });

    await publishEntry(author, published.id);
    await publishEntry(author, deleted.id);
    const deleteResponse = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${deleted.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleteResponse.status).toBe(204);

    const all = await request(app.getHttpServer())
      .get('/api/v1/me/entries')
      .set('Authorization', `Bearer ${author.accessToken}`);

    expect(all.status).toBe(200);
    expect(all.body.items).toHaveLength(3);
    expect(all.body.items.every((item: { authorId: string }) => item.authorId === author.id)).toBe(
      true,
    );
    const draftItem = all.body.items.find((item: { id: string }) => item.id === draft.id);
    expect(draftItem.category).toMatchObject({
      id: category.id,
      name: 'My entries category',
    });
    const deletedItem = all.body.items.find((item: { id: string }) => item.id === deleted.id);
    expect(deletedItem.status).toBe('deleted');
    expect(deletedItem.deletedAt).toEqual(expect.any(String));
    expect(deletedItem.restoreUntil).toEqual(expect.any(String));

    const deletedOnly = await request(app.getHttpServer())
      .get('/api/v1/me/entries')
      .query({ status: 'deleted' })
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deletedOnly.status).toBe(200);
    expect(deletedOnly.body.items).toHaveLength(1);
    expect(deletedOnly.body.items[0].id).toBe(deleted.id);

    const articlesOnly = await request(app.getHttpServer())
      .get('/api/v1/me/entries')
      .query({ type: 'article' })
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(articlesOnly.body.items).toHaveLength(2);

    const paged = await request(app.getHttpServer())
      .get('/api/v1/me/entries')
      .query({ page: 1, pageSize: 2, sort: 'updatedAt:desc' })
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(paged.status).toBe(200);
    expect(paged.body.items).toHaveLength(2);
    expect(paged.body.pagination).toMatchObject({ total: 3, totalPages: 2 });

    const otherUser = await request(app.getHttpServer())
      .get('/api/v1/me/entries')
      .set('Authorization', `Bearer ${guest.accessToken}`);
    expect(otherUser.status).toBe(200);
    expect(otherUser.body.items).toHaveLength(0);

    const anonymous = await request(app.getHttpServer()).get('/api/v1/me/entries');
    expect(anonymous.status).toBe(401);
  });

  it('soft deletes, restores and purges expired entries', async () => {
    const author = await createUser('restore-author');
    const other = await createUser('restore-other');
    const title = `Restore ${randomUUID()}`;
    const entry = await createEntry(author, { title });

    const restoreNotDeleted = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/restore`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(restoreNotDeleted.status).toBe(409);
    expect(restoreNotDeleted.body.code).toBe('ENTRY_NOT_DELETED');

    await publishEntry(author, entry.id);

    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(deleted.status).toBe(204);

    const deletedAudit = await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_DELETED);
    expect(deletedAudit).toHaveLength(1);
    expect(deletedAudit[0]).toMatchObject({
      actorId: author.id,
      targetType: 'entry',
      targetId: entry.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        authorId: author.id,
        previousStatus: 'published',
        status: 'deleted',
      },
    });
    expect(await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_ADMIN_DELETED)).toHaveLength(0);
    expect(await outboxEventsFor(entry.id, 'entry.deleted')).toHaveLength(1);

    const publicAfterDelete = await request(app.getHttpServer()).get(`/api/v1/entries/${entry.id}`);
    expect(publicAfterDelete.status).toBe(404);

    const ownerAfterDelete = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(ownerAfterDelete.status).toBe(200);
    expect(ownerAfterDelete.body.status).toBe('deleted');
    expect(ownerAfterDelete.body.deletedAt).toEqual(expect.any(String));

    const otherRestore = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/restore`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherRestore.status).toBe(404);

    const restored = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/restore`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(restored.status).toBe(200);
    expect(restored.body.status).toBe('published');
    expect(restored.body.deletedAt).toBeNull();

    const restoredAudit = await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_RESTORED);
    expect(restoredAudit).toHaveLength(1);
    expect(restoredAudit[0]).toMatchObject({
      actorId: author.id,
      targetType: 'entry',
      targetId: entry.id,
      metadata: {
        authorId: author.id,
        previousStatus: 'deleted',
        restoredStatus: 'published',
        status: 'published',
      },
    });
    expect(await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_ADMIN_RESTORED)).toHaveLength(0);
    expect(await outboxEventsFor(entry.id, 'entry.restored')).toHaveLength(1);

    const publicAfterRestore = await request(app.getHttpServer()).get(
      `/api/v1/entries/${entry.id}`,
    );
    expect(publicAfterRestore.status).toBe(200);

    const deleteAgain = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleteAgain.status).toBe(204);
    expect(await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_DELETED)).toHaveLength(2);
    expect(await outboxEventsFor(entry.id, 'entry.deleted')).toHaveLength(2);

    // Deleting an already deleted entry is an idempotent no-op.
    const deleteRepeated = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleteRepeated.status).toBe(204);
    expect(await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_DELETED)).toHaveLength(2);
    expect(await outboxEventsFor(entry.id, 'entry.deleted')).toHaveLength(2);

    await db
      .update(entries)
      .set({ deletedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) })
      .where(eq(entries.id, entry.id));

    const expired = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/restore`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(expired.status).toBe(410);
    expect(expired.body.code).toBe('ENTRY_RESTORE_WINDOW_EXPIRED');

    const purgedAudit = await auditEventsFor(entry.id, AUDIT_ACTIONS.ENTRY_PURGED);
    expect(purgedAudit).toHaveLength(1);
    expect(purgedAudit[0]).toMatchObject({
      actorId: author.id,
      targetType: 'entry',
      targetId: entry.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        authorId: author.id,
        title,
        previousStatus: 'deleted',
        deletedFromStatus: 'published',
        attachmentCount: 0,
      },
    });
    // The final `entry.deleted` outbox event is written by the purge.
    expect(await outboxEventsFor(entry.id, 'entry.deleted')).toHaveLength(3);

    const purged = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(purged.status).toBe(404);
  });

  it('filters by category descendants, author, dates, type, language and template', async () => {
    const author = await createUser('filter-author');
    const other = await createUser('filter-other');
    const parent = await createCategory('Filter parent');
    const [child] = await db
      .insert(categories)
      .values({
        name: 'Filter child',
        slug: `filter-child-${randomUUID()}`,
        parentId: parent.id,
      })
      .returning({ id: categories.id });
    const otherCategory = await createCategory('Filter other');

    if (!child) {
      throw new Error('Child category was not created');
    }

    createdCategoryIds.push(child.id);

    const tagAlpha = `filter-a-${randomUUID().slice(0, 8)}`;
    const tagBeta = `filter-b-${randomUUID().slice(0, 8)}`;
    const parentEntry = await createEntry(author, {
      title: `Filter parent ${randomUUID()}`,
      categoryId: parent.id,
      tags: [tagAlpha, tagBeta],
      type: 'article',
      language: 'typescript',
    });
    const childEntry = await createEntry(author, {
      title: `Filter child ${randomUUID()}`,
      categoryId: child.id,
      tags: [tagAlpha],
      type: 'article',
      language: 'typescript',
    });
    const snippetEntry = await createEntry(other, {
      title: `Filter snippet ${randomUUID()}`,
      categoryId: otherCategory.id,
      tags: [tagBeta],
      type: 'snippet',
      language: 'python',
    });
    const templateEntry = await createEntry(other, {
      title: `Filter template ${randomUUID()}`,
      categoryId: otherCategory.id,
      tags: [tagAlpha, tagBeta],
      type: 'snippet',
      language: 'python',
    });

    for (const entry of [parentEntry, childEntry]) {
      await publishEntry(author, entry.id);
    }

    for (const entry of [snippetEntry, templateEntry]) {
      await publishEntry(other, entry.id);
    }

    await db
      .update(entries)
      .set({ createdAt: new Date('2026-01-10T10:00:00.000Z'), viewsCount: 10 })
      .where(eq(entries.id, parentEntry.id));
    await db
      .update(entries)
      .set({ createdAt: new Date('2026-01-20T10:00:00.000Z'), viewsCount: 20 })
      .where(eq(entries.id, childEntry.id));
    await db
      .update(entries)
      .set({ createdAt: new Date('2026-02-10T10:00:00.000Z'), viewsCount: 30 })
      .where(eq(entries.id, snippetEntry.id));
    await db
      .update(entries)
      .set({
        createdAt: new Date('2026-02-20T10:00:00.000Z'),
        viewsCount: 40,
        isOfficialTemplate: true,
      })
      .where(eq(entries.id, templateEntry.id));

    const byCategory = await request(app.getHttpServer()).get('/api/v1/entries').query({
      categoryId: parent.id,
      pageSize: 100,
    });
    expect(byCategory.status).toBe(200);
    expect(byCategory.body.items.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([parentEntry.id, childEntry.id]),
    );
    expect(byCategory.body.items.map((item: { id: string }) => item.id)).not.toContain(
      snippetEntry.id,
    );

    const byDate = await request(app.getHttpServer()).get('/api/v1/entries').query({
      authorId: author.id,
      dateFrom: '2026-01-15',
      dateTo: '2026-01-31',
    });
    expect(byDate.status).toBe(200);
    expect(byDate.body.items.map((item: { id: string }) => item.id)).toEqual([childEntry.id]);

    const byTypeAndLanguage = await request(app.getHttpServer()).get('/api/v1/entries').query({
      authorId: other.id,
      type: 'snippet',
      language: 'python',
    });
    expect(byTypeAndLanguage.status).toBe(200);
    expect(byTypeAndLanguage.body.items).toHaveLength(2);

    const templates = await request(app.getHttpServer()).get('/api/v1/entries').query({
      authorId: other.id,
      isTemplate: true,
    });
    expect(templates.status).toBe(200);
    expect(templates.body.items.map((item: { id: string }) => item.id)).toEqual([templateEntry.id]);

    const reservedRoom = await request(app.getHttpServer()).get('/api/v1/entries').query({
      authorId: author.id,
      roomId: randomUUID(),
    });
    expect(reservedRoom.status).toBe(400);
    expect(reservedRoom.body.code).toBe('VALIDATION_ERROR');

    const badRange = await request(app.getHttpServer()).get('/api/v1/entries').query({
      dateFrom: '2026-02-01',
      dateTo: '2026-01-01',
    });
    expect(badRange.status).toBe(400);
    expect(badRange.body.code).toBe('INVALID_DATE_RANGE');

    const badMode = await request(app.getHttpServer()).get('/api/v1/entries').query({
      tags: tagAlpha,
      tagsMode: 'xor',
    });
    expect(badMode.status).toBe(400);

    const badCategory = await request(app.getHttpServer()).get('/api/v1/entries').query({
      categoryId: 'not-a-uuid',
    });
    expect(badCategory.status).toBe(400);

    const badLimit = await request(app.getHttpServer()).get('/api/v1/entries').query({
      limit: 0,
    });
    expect(badLimit.status).toBe(400);
  });

  it('filters by tags with AND/OR, sorts by views and supports limit', async () => {
    const author = await createUser('tags-filter-author');
    const tagAlpha = `and-a-${randomUUID().slice(0, 8)}`;
    const tagBeta = `and-b-${randomUUID().slice(0, 8)}`;
    const both = await createEntry(author, {
      title: `Both tags ${randomUUID()}`,
      tags: [tagAlpha, tagBeta],
    });
    const onlyAlpha = await createEntry(author, {
      title: `Alpha tag ${randomUUID()}`,
      tags: [tagAlpha],
    });
    const onlyBeta = await createEntry(author, {
      title: `Beta tag ${randomUUID()}`,
      tags: [tagBeta],
    });
    const bothOther = await createEntry(author, {
      title: `Both tags other ${randomUUID()}`,
      tags: [tagAlpha, tagBeta],
    });

    for (const entry of [both, onlyAlpha, onlyBeta, bothOther]) {
      await publishEntry(author, entry.id);
    }

    await db.update(entries).set({ viewsCount: 10 }).where(eq(entries.id, both.id));
    await db.update(entries).set({ viewsCount: 20 }).where(eq(entries.id, onlyAlpha.id));
    await db.update(entries).set({ viewsCount: 30 }).where(eq(entries.id, onlyBeta.id));
    await db.update(entries).set({ viewsCount: 40 }).where(eq(entries.id, bothOther.id));

    const andMode = await request(app.getHttpServer())
      .get('/api/v1/entries')
      .query({
        tags: `${tagAlpha},${tagBeta}`,
        tagsMode: 'and',
        pageSize: 100,
      });
    expect(andMode.status).toBe(200);
    expect(andMode.body.items.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([both.id, bothOther.id]),
    );
    expect(andMode.body.items.map((item: { id: string }) => item.id)).not.toContain(onlyAlpha.id);
    expect(andMode.body.items.map((item: { id: string }) => item.id)).not.toContain(onlyBeta.id);

    const orMode = await request(app.getHttpServer())
      .get('/api/v1/entries')
      .query({
        tags: `${tagAlpha},${tagBeta}`,
        tagsMode: 'or',
        pageSize: 100,
      });
    expect(orMode.status).toBe(200);
    expect(orMode.body.items.map((item: { id: string }) => item.id)).toEqual(
      expect.arrayContaining([both.id, onlyAlpha.id, onlyBeta.id, bothOther.id]),
    );

    const sorted = await request(app.getHttpServer())
      .get('/api/v1/entries')
      .query({
        tags: `${tagAlpha},${tagBeta}`,
        tagsMode: 'or',
        sort: 'viewsCount:desc',
        limit: 2,
      });
    expect(sorted.status).toBe(200);
    expect(sorted.body.items.map((item: { id: string }) => item.id)).toEqual([
      bothOther.id,
      onlyBeta.id,
    ]);
    expect(sorted.body.pagination).toMatchObject({ pageSize: 2, total: 4, totalPages: 2 });
  });

  it('includes the author and counts unique views', async () => {
    const author = await createUser('views-author');
    const entry = await createEntry(author);
    const draftView = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('User-Agent', 'viewer-author');

    expect(draftView.status).toBe(200);
    expect(draftView.body.author).toMatchObject({
      id: author.id,
      displayName: 'Entries Test',
      avatarUrl: null,
    });
    expect(draftView.body.viewsCount).toBe(0);

    await publishEntry(author, entry.id);

    const firstView = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('User-Agent', 'viewer-a');
    expect(firstView.status).toBe(200);
    expect(firstView.body.viewsCount).toBe(1);

    const repeatedView = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('User-Agent', 'viewer-a');
    expect(repeatedView.status).toBe(200);
    expect(repeatedView.body.viewsCount).toBe(1);

    const secondViewer = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('User-Agent', 'viewer-b');
    expect(secondViewer.status).toBe(200);
    expect(secondViewer.body.viewsCount).toBe(2);
  });

  it('exports public entries as Markdown with safe headers and without counting views', async () => {
    const author = await createUser('export-author');
    const other = await createUser('export-other');
    const admin = await createAdmin('export-admin');
    const category = await createCategory('Экспорт категория');
    const suffix = randomUUID().slice(0, 8);
    const title = `Экспорт записи ${suffix}`;
    const description = 'Первая строка описания\nВторая строка описания';
    const bodyMd = '## Раздел\n\nПривет, мир! 🌍\n\n```ts\nconst x = 1;\n```\n';
    const tagA = `export-a-${suffix}`;
    const tagB = `export-b-${suffix}`;
    const entry = await createEntry(author, {
      title,
      description,
      bodyMd,
      categoryId: category.id,
      language: 'typescript',
      tags: [tagB, tagA],
    });
    await publishEntry(author, entry.id);

    const [before] = await db
      .select({
        viewsCount: entries.viewsCount,
        createdAt: entries.createdAt,
        updatedAt: entries.updatedAt,
        publishedAt: entries.publishedAt,
      })
      .from(entries)
      .where(eq(entries.id, entry.id));

    if (!before) {
      throw new Error('Entry was not found');
    }

    expect(before.viewsCount).toBe(0);

    const guest = await requestExport(entry.id).set('User-Agent', 'export-guest');
    expect(guest.status).toBe(200);
    expect(guest.headers['content-type']).toBe('text/markdown; charset=utf-8');
    expect(guest.headers['x-content-type-options']).toBe('nosniff');
    expect(guest.headers['cache-control']).toBe('private, no-store');
    expect(guest.headers['x-injected']).toBeUndefined();

    const contentDisposition = guest.headers['content-disposition'] as string;
    expect(contentDisposition).toMatch(
      /^attachment; filename="[a-z0-9-]+\.md"; filename\*=UTF-8''[A-Za-z0-9%._~-]+$/,
    );
    expect(contentDisposition).not.toMatch(/[\r\n]/);
    expect(contentDisposition.match(/"/g)).toHaveLength(2);
    const encodedName = /filename\*=UTF-8''(.+)$/.exec(contentDisposition)?.[1] ?? '';
    expect(decodeURIComponent(encodedName)).toBe(`${title}.md`);

    const text = guest.text;
    expect(text).toContain(`# ${title}\n`);
    expect(text).toContain('> Первая строка описания\n> Вторая строка описания\n');
    expect(text).toContain('- **Тип:** Статья\n');
    expect(text).toContain('- **Статус:** Опубликована\n');
    expect(text).toContain('- **Автор:** Entries Test\n');
    expect(text).toContain('- **Категория:** Экспорт категория\n');
    expect(text).toContain(`- **Теги:** ${tagA}, ${tagB}\n`);
    expect(text).toContain('- **Язык:** typescript\n');
    expect(text).toContain(`- **Создано:** ${before.createdAt.toISOString()}\n`);
    expect(text).toContain(`- **Обновлено:** ${before.updatedAt.toISOString()}\n`);
    expect(text).toContain(`- **Опубликовано:** ${before.publishedAt?.toISOString()}\n`);
    expect(text).not.toContain('**Удалено:**');
    expect(text).not.toContain('**Восстановить до:**');
    expect(text).not.toContain('**Официальный шаблон:**');
    expect(text).toContain('\n---\n\n## Раздел\n');
    expect(text.endsWith(bodyMd)).toBe(true);
    expect(text.endsWith('\n')).toBe(true);

    const [after] = await db
      .select({ viewsCount: entries.viewsCount })
      .from(entries)
      .where(eq(entries.id, entry.id));
    expect(after?.viewsCount).toBe(0);

    const adminExport = await requestExport(entry.id, admin);
    expect(adminExport.status).toBe(200);
    expect(adminExport.text).toContain(`# ${title}\n`);

    const otherExport = await requestExport(entry.id, other);
    expect(otherExport.status).toBe(200);
  });

  it('enforces export visibility for drafts, hidden, deleted and room entries', async () => {
    const author = await createUser('export-vis-author');
    const other = await createUser('export-vis-other');
    const admin = await createAdmin('export-vis-admin');

    const draft = await createEntry(author, { title: `Экспорт черновика ${randomUUID()}` });

    const draftAuthor = await requestExport(draft.id, author);
    expect(draftAuthor.status).toBe(200);
    expect(draftAuthor.text).toContain('- **Статус:** Черновик\n');

    for (const user of [null, other, admin]) {
      const response = await requestExport(draft.id, user);
      expect(response.status).toBe(404);
      expect(response.body?.code).toBe('ENTRY_NOT_FOUND');
    }

    const hiddenEntry = await createEntry(author, { title: `Экспорт скрытой ${randomUUID()}` });
    await publishEntry(author, hiddenEntry.id);
    const hide = await request(app.getHttpServer())
      .post(`/api/v1/entries/${hiddenEntry.id}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(hide.status).toBe(200);

    const hiddenAuthor = await requestExport(hiddenEntry.id, author);
    expect(hiddenAuthor.status).toBe(200);
    expect(hiddenAuthor.text).toContain('- **Статус:** Скрыта\n');
    expect((await requestExport(hiddenEntry.id, admin)).status).toBe(200);

    for (const user of [null, other]) {
      const response = await requestExport(hiddenEntry.id, user);
      expect(response.status).toBe(404);
    }

    const deletedPublic = await createEntry(author, { title: `Экспорт удалённой ${randomUUID()}` });
    await publishEntry(author, deletedPublic.id);
    const deletePublic = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${deletedPublic.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deletePublic.status).toBe(204);

    const deletedAuthor = await requestExport(deletedPublic.id, author);
    expect(deletedAuthor.status).toBe(200);
    expect(deletedAuthor.text).toContain('- **Статус:** Удалена\n');
    expect(deletedAuthor.text).toContain('- **Удалено:** ');
    expect(deletedAuthor.text).toContain('- **Восстановить до:** ');
    expect((await requestExport(deletedPublic.id, admin)).status).toBe(200);

    for (const user of [null, other]) {
      const response = await requestExport(deletedPublic.id, user);
      expect(response.status).toBe(404);
    }

    const deletedDraft = await createEntry(author, {
      title: `Экспорт удалённого черновика ${randomUUID()}`,
    });
    const deleteDraft = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${deletedDraft.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleteDraft.status).toBe(204);

    expect((await requestExport(deletedDraft.id, author)).status).toBe(200);
    expect((await requestExport(deletedDraft.id, admin)).status).toBe(404);
    expect((await requestExport(deletedDraft.id)).status).toBe(404);

    const roomEntry = await createEntry(author, { title: `Экспорт комнаты ${randomUUID()}` });
    await publishEntry(author, roomEntry.id);
    await db.update(entries).set({ roomId: randomUUID() }).where(eq(entries.id, roomEntry.id));

    expect((await requestExport(roomEntry.id, author)).status).toBe(200);

    for (const user of [null, other, admin]) {
      const response = await requestExport(roomEntry.id, user);
      expect(response.status).toBe(404);
    }
  });

  it('sanitizes hostile export titles and never injects response headers', async () => {
    const author = await createUser('export-injection-author');
    const title = 'Экспорт "кавычки" / слэш\r\nX-Injected: 1';
    const description = 'Описание\r\nс переносом';
    const entry = await createEntry(author, { title, description, bodyMd: 'Тело\n' });
    await publishEntry(author, entry.id);

    const response = await requestExport(entry.id);
    expect(response.status).toBe(200);
    expect(response.headers['x-injected']).toBeUndefined();

    const contentDisposition = response.headers['content-disposition'] as string;
    expect(contentDisposition).not.toMatch(/[\r\n]/);
    expect(contentDisposition).toMatch(
      /^attachment; filename="[a-z0-9-]+\.md"; filename\*=UTF-8''[A-Za-z0-9%._~-]+$/,
    );
    expect(contentDisposition.match(/"/g)).toHaveLength(2);

    const encodedName = /filename\*=UTF-8''(.+)$/.exec(contentDisposition)?.[1] ?? '';
    const decodedName = decodeURIComponent(encodedName);
    expect(decodedName).toBe('Экспорт кавычки слэш X-Injected 1.md');
    expect(decodedName).not.toMatch(/["/\\:\r\n]/);

    expect(response.text.startsWith('# Экспорт "кавычки" / слэш X-Injected: 1\n')).toBe(true);
    expect(response.text).toContain('> Описание\n> с переносом');
    expect(response.text).not.toContain('\r\nX-Injected');
  });

  it('rejects unsafe Markdown and allows code examples', async () => {
    const author = await createUser('markdown-safety');

    async function createWithBody(bodyMd: string) {
      return request(app.getHttpServer())
        .post('/api/v1/entries')
        .set('Authorization', `Bearer ${author.accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send({
          type: 'article',
          title: 'Markdown safety',
          description: 'Markdown safety check',
          bodyMd,
        });
    }

    const script = await createWithBody('<script>alert(1)</script>');
    expect(script.status).toBe(400);
    expect(script.body.code).toBe('UNSAFE_MARKDOWN_HTML');

    const eventHandler = await createWithBody('<img src=x onerror=alert(1)>');
    expect(eventHandler.status).toBe(400);
    expect(eventHandler.body.code).toBe('UNSAFE_MARKDOWN_HTML');

    const javascriptLink = await createWithBody('[x](javascript:alert(1))');
    expect(javascriptLink.status).toBe(400);
    expect(javascriptLink.body.code).toBe('UNSAFE_MARKDOWN_URL');

    const dataLink = await createWithBody('![x](data:image/png;base64,AAAA)');
    expect(dataLink.status).toBe(400);
    expect(dataLink.body.code).toBe('UNSAFE_MARKDOWN_URL');

    const codeExample = await createWithBody(
      '```html\n<script>alert(1)</script>\n[x](javascript:alert(1))\n```',
    );
    expect(codeExample.status).toBe(201);

    const genericType = await createWithBody('Use `Array<T>` and List<T> in code.');
    expect(genericType.status).toBe(201);

    const update = await request(app.getHttpServer())
      .patch(`/api/v1/entries/${codeExample.body.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ bodyMd: '<div onclick="alert(1)">x</div>' });
    expect(update.status).toBe(400);
    expect(update.body.code).toBe('UNSAFE_MARKDOWN_HTML');
  });
});
