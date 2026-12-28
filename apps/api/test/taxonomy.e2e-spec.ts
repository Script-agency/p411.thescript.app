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
const TEST_USER_AGENT = 'taxonomy-e2e-agent';

const verificationMessages: VerificationEmailPayload[] = [];

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    verificationMessages.push(payload);
  }),
};

type TestUser = {
  id: string;
  accessToken: string;
};

describe('Taxonomy (e2e)', () => {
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
    const categoryIds = [...createdCategoryIds];
    const tagIds = [...createdTagIds];
    const entryIds = [...createdEntryIds];
    const targetIds = [...categoryIds, ...tagIds];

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

    if (createdUserIds.length > 0) {
      await db.delete(entries).where(inArray(entries.authorId, createdUserIds));
    }

    if (categoryIds.length > 0 || tagIds.length > 0 || entryIds.length > 0) {
      await db
        .delete(outboxEvents)
        .where(inArray(outboxEvents.aggregateId, [...categoryIds, ...tagIds, ...entryIds]));
    }

    if (categoryIds.length > 0) {
      await db
        .update(categories)
        .set({ parentId: null })
        .where(inArray(categories.id, categoryIds));
      await db.delete(categories).where(inArray(categories.id, categoryIds));
    }

    if (tagIds.length > 0) {
      await db.delete(tags).where(inArray(tags.id, tagIds));
    }

    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    await app?.close();
  });

  function collectTags(response: { body?: unknown }): void {
    const body = response.body as { tags?: Array<{ id: string }> } | undefined;

    for (const tag of body?.tags ?? []) {
      createdTagIds.add(tag.id);
    }
  }

  async function createUser(prefix: string, admin = false): Promise<TestUser> {
    verificationMessages.length = 0;
    const email = `${prefix}-${randomUUID()}@example.com`;

    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Taxonomy Test' });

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
      accessToken: login.body.accessToken as string,
    };

    createdUserIds.push(user.id);

    if (admin) {
      await db.update(users).set({ globalRole: 'admin' }).where(eq(users.id, user.id));
    }

    return user;
  }

  async function createEntry(
    user: TestUser,
    payload: { title: string; categoryId?: string; tags: string[] },
  ): Promise<{ id: string; tags: Array<{ id: string; name: string; slug: string }> }> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        type: 'article',
        title: payload.title,
        description: 'Taxonomy test entry',
        bodyMd: '# Taxonomy',
        categoryId: payload.categoryId,
        tags: payload.tags,
      });

    expect(response.status).toBe(201);
    collectTags(response);

    const created = response.body as {
      id: string;
      tags: Array<{ id: string; name: string; slug: string }>;
    };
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
    aggregateId: string,
    eventType: string,
  ): Promise<Array<typeof outboxEvents.$inferSelect>> {
    return db
      .select()
      .from(outboxEvents)
      .where(and(eq(outboxEvents.aggregateId, aggregateId), eq(outboxEvents.eventType, eventType)));
  }

  it('manages the category tree with admin CRUD, cycles and deletion guards', async () => {
    const admin = await createUser('category-admin', true);
    const user = await createUser('category-user');
    const publicTree = await request(app.getHttpServer()).get('/api/v1/categories');

    expect(publicTree.status).toBe(200);
    const seededSlugs = [
      'frontend',
      'backend',
      'devops',
      'bazy-dannykh',
      'bezopasnost',
      'mobilnaya-razrabotka',
      'instrumenty-i-okruzhenie',
    ];
    const flatten = (items: Array<{ slug: string; children?: unknown[] }>): string[] =>
      items.flatMap((item) => [
        item.slug,
        ...flatten((item.children ?? []) as Array<{ slug: string; children?: unknown[] }>),
      ]);
    expect(flatten(publicTree.body.items)).toEqual(expect.arrayContaining(seededSlugs));

    const slug = `category-${randomUUID().slice(0, 8)}`;
    const rootName = 'Категория тест';
    const rootResponse = await request(app.getHttpServer())
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ name: rootName, slug, sortOrder: 100 });
    expect(rootResponse.status).toBe(201);
    expect(rootResponse.body).toMatchObject({
      name: rootName,
      slug,
      sortOrder: 100,
      parentId: null,
    });
    const root = rootResponse.body as { id: string };
    createdCategoryIds.push(root.id);

    const rootAudit = await auditEventsFor(root.id, AUDIT_ACTIONS.CATEGORY_CREATED);
    expect(rootAudit).toHaveLength(1);
    expect(rootAudit[0]).toMatchObject({
      actorId: admin.id,
      action: AUDIT_ACTIONS.CATEGORY_CREATED,
      targetType: 'category',
      targetId: root.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        name: rootName,
        slug,
        parentId: null,
        sortOrder: 100,
        affectedEntryIds: [],
      },
    });
    expect(rootAudit[0]?.ip).toBeTruthy();

    const rootCreatedOutbox = await outboxEventsFor(root.id, 'category.created');
    expect(rootCreatedOutbox).toHaveLength(1);
    expect(rootCreatedOutbox[0]).toMatchObject({
      aggregateType: 'category',
      aggregateId: root.id,
      payload: {
        categoryId: root.id,
        name: rootName,
        slug,
        parentId: null,
        sortOrder: 100,
        affectedEntryIds: [],
      },
    });
    expect(rootCreatedOutbox[0]?.payload.version).toEqual(expect.any(Number));

    const childSlug = `child-${randomUUID().slice(0, 8)}`;
    const childResponse = await request(app.getHttpServer())
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ name: 'Дочерняя категория', slug: childSlug, parentId: root.id, sortOrder: 1 });
    expect(childResponse.status).toBe(201);
    expect(childResponse.body.parentId).toBe(root.id);
    const child = childResponse.body as { id: string };
    createdCategoryIds.push(child.id);

    const childCreatedAudit = await auditEventsFor(child.id, AUDIT_ACTIONS.CATEGORY_CREATED);
    expect(childCreatedAudit).toHaveLength(1);
    expect(childCreatedAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'category',
      targetId: child.id,
      metadata: {
        name: 'Дочерняя категория',
        slug: childSlug,
        parentId: root.id,
        sortOrder: 1,
        affectedEntryIds: [],
      },
    });
    expect(await outboxEventsFor(child.id, 'category.created')).toHaveLength(1);

    const autoSlugSuffix = randomUUID().slice(0, 8);
    const autoSlugResponse = await request(app.getHttpServer())
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ name: `Новая ${autoSlugSuffix}` });
    expect(autoSlugResponse.status).toBe(201);
    expect(autoSlugResponse.body.slug).toBe(`novaya-${autoSlugSuffix}`);
    createdCategoryIds.push(autoSlugResponse.body.id as string);

    const tree = await request(app.getHttpServer()).get('/api/v1/categories');
    const treeRoot = flatten(tree.body.items).includes(slug);
    expect(treeRoot).toBe(true);
    expect(flatten(tree.body.items)).toEqual(expect.arrayContaining([slug, childSlug]));

    const cycle = await request(app.getHttpServer())
      .patch(`/api/v1/admin/categories/${root.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ parentId: child.id });
    expect(cycle.status).toBe(409);
    expect(cycle.body.code).toBe('CATEGORY_CYCLE');
    // Failed mutations must not leave audit or outbox traces.
    expect(await auditEventsFor(root.id, AUDIT_ACTIONS.CATEGORY_UPDATED)).toHaveLength(0);
    expect(await outboxEventsFor(root.id, 'category.updated')).toHaveLength(0);

    const conflict = await request(app.getHttpServer())
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ name: 'Duplicate', slug });
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('CATEGORY_SLUG_CONFLICT');

    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/admin/categories/${child.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ name: 'Переименованная категория', sortOrder: 5 });
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe('Переименованная категория');
    expect(renamed.body.sortOrder).toBe(5);

    const childRenamedAudit = await auditEventsFor(child.id, AUDIT_ACTIONS.CATEGORY_UPDATED);
    expect(childRenamedAudit).toHaveLength(1);
    expect(childRenamedAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'category',
      targetId: child.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        name: 'Переименованная категория',
        slug: childSlug,
        parentId: root.id,
        sortOrder: 5,
        affectedEntryIds: [],
      },
    });
    expect(await outboxEventsFor(child.id, 'category.updated')).toHaveLength(1);

    const forbidden = await request(app.getHttpServer())
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ name: 'Forbidden' });
    expect(forbidden.status).toBe(403);

    const anonymous = await request(app.getHttpServer())
      .post('/api/v1/admin/categories')
      .send({ name: 'Anonymous' });
    expect(anonymous.status).toBe(401);

    const hasChildren = await request(app.getHttpServer())
      .delete(`/api/v1/admin/categories/${root.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(hasChildren.status).toBe(409);
    expect(hasChildren.body.code).toBe('CATEGORY_HAS_CHILDREN');

    const entry = await createEntry(admin, {
      title: `Category entry ${randomUUID()}`,
      categoryId: child.id,
      tags: [],
    });

    // Updating the root must include records of descendant categories.
    const rootUpdated = await request(app.getHttpServer())
      .patch(`/api/v1/admin/categories/${root.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ description: 'Описание корневой категории', sortOrder: 101 });
    expect(rootUpdated.status).toBe(200);
    expect(rootUpdated.body).toMatchObject({
      description: 'Описание корневой категории',
      sortOrder: 101,
    });

    const rootUpdatedAudit = await auditEventsFor(root.id, AUDIT_ACTIONS.CATEGORY_UPDATED);
    expect(rootUpdatedAudit).toHaveLength(1);
    expect(rootUpdatedAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'category',
      targetId: root.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        name: rootName,
        slug,
        parentId: null,
        sortOrder: 101,
        affectedEntryIds: [entry.id],
      },
    });

    const rootUpdatedOutbox = await outboxEventsFor(root.id, 'category.updated');
    expect(rootUpdatedOutbox).toHaveLength(1);
    expect(rootUpdatedOutbox[0]?.payload).toMatchObject({
      categoryId: root.id,
      name: rootName,
      slug,
      parentId: null,
      sortOrder: 101,
      affectedEntryIds: [entry.id],
    });

    const hasEntries = await request(app.getHttpServer())
      .delete(`/api/v1/admin/categories/${child.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(hasEntries.status).toBe(409);
    expect(hasEntries.body.code).toBe('CATEGORY_HAS_ENTRIES');
    expect(await auditEventsFor(child.id, AUDIT_ACTIONS.CATEGORY_DELETED)).toHaveLength(0);
    expect(await outboxEventsFor(child.id, 'category.deleted')).toHaveLength(0);

    await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);

    await db.update(entries).set({ categoryId: null }).where(eq(entries.id, entry.id));

    const moveToRoot = await request(app.getHttpServer())
      .patch(`/api/v1/admin/categories/${child.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ parentId: null });
    expect(moveToRoot.status).toBe(200);
    expect(moveToRoot.body.parentId).toBeNull();

    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/admin/categories/${child.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(deleted.status).toBe(204);

    const childDeletedAudit = await auditEventsFor(child.id, AUDIT_ACTIONS.CATEGORY_DELETED);
    expect(childDeletedAudit).toHaveLength(1);
    expect(childDeletedAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'category',
      targetId: child.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        name: 'Переименованная категория',
        slug: childSlug,
        parentId: null,
        sortOrder: 5,
        affectedEntryIds: [],
      },
    });

    const childDeletedOutbox = await outboxEventsFor(child.id, 'category.deleted');
    expect(childDeletedOutbox).toHaveLength(1);
    expect(childDeletedOutbox[0]?.payload).toMatchObject({
      categoryId: child.id,
      name: 'Переименованная категория',
      slug: childSlug,
      parentId: null,
      sortOrder: 5,
      affectedEntryIds: [],
    });

    // The failed deletion of the root must not produce a deleted event.
    expect(await auditEventsFor(root.id, AUDIT_ACTIONS.CATEGORY_DELETED)).toHaveLength(0);
    expect(await outboxEventsFor(root.id, 'category.deleted')).toHaveLength(0);
  });

  it('supports tag autocomplete and admin rename, merge and delete', async () => {
    const admin = await createUser('tag-admin', true);
    const user = await createUser('tag-user');
    const suffix = randomUUID().slice(0, 8);
    const sourceName = `source-${suffix}`;
    const targetName = `target-${suffix}`;

    const entry = await createEntry(user, {
      title: `Tag entry ${randomUUID()}`,
      tags: [sourceName, targetName],
    });
    const source = entry.tags.find((tag) => tag.name === sourceName);
    const target = entry.tags.find((tag) => tag.name === targetName);

    expect(source).toBeDefined();
    expect(target).toBeDefined();

    if (!source || !target) {
      throw new Error('Tags were not created');
    }

    const targetEntry = await createEntry(user, {
      title: `Tag target entry ${randomUUID()}`,
      tags: [targetName],
    });

    const autocomplete = await request(app.getHttpServer())
      .get('/api/v1/tags/autocomplete')
      .query({ q: sourceName });
    expect(autocomplete.status).toBe(200);
    expect(autocomplete.body.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: source.id, name: sourceName })]),
    );

    const list = await request(app.getHttpServer()).get('/api/v1/tags').query({ q: targetName });
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: target.id })]),
    );

    const anonymousList = await request(app.getHttpServer()).get('/api/v1/admin/tags');
    expect(anonymousList.status).toBe(401);

    const forbiddenList = await request(app.getHttpServer())
      .get('/api/v1/admin/tags')
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(forbiddenList.status).toBe(403);

    const adminList = await request(app.getHttpServer())
      .get('/api/v1/admin/tags')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ q: targetName });
    expect(adminList.status).toBe(200);
    expect(adminList.body.items).toEqual([
      {
        id: target.id,
        name: targetName,
        slug: target.slug,
        entriesCount: 2,
      },
    ]);

    const limitedList = await request(app.getHttpServer())
      .get('/api/v1/admin/tags')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ limit: 1 });
    expect(limitedList.status).toBe(200);
    expect(limitedList.body.items).toHaveLength(1);
    expect(typeof limitedList.body.items[0].entriesCount).toBe('number');

    const emptySearch = await request(app.getHttpServer())
      .get('/api/v1/admin/tags')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ q: `missing-${suffix}` });
    expect(emptySearch.status).toBe(200);
    expect(emptySearch.body.items).toEqual([]);

    const invalidLimit = await request(app.getHttpServer())
      .get('/api/v1/admin/tags')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ limit: 0 });
    expect(invalidLimit.status).toBe(400);
    expect(invalidLimit.body.code).toBe('VALIDATION_ERROR');

    const tooLongQuery = await request(app.getHttpServer())
      .get('/api/v1/admin/tags')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .query({ q: 'x'.repeat(51) });
    expect(tooLongQuery.status).toBe(400);

    const forbidden = await request(app.getHttpServer())
      .patch(`/api/v1/admin/tags/${source.id}`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ name: 'forbidden' });
    expect(forbidden.status).toBe(403);

    const renamedName = `renamed-${suffix}`;
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/admin/tags/${source.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ name: renamedName });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ id: source.id, name: renamedName, slug: source.slug });
    createdTagIds.add(renamed.body.id as string);

    const renameAudit = await auditEventsFor(source.id, AUDIT_ACTIONS.TAG_RENAMED);
    expect(renameAudit).toHaveLength(1);
    expect(renameAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'tag',
      targetId: source.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        tagId: source.id,
        name: renamedName,
        slug: source.slug,
        affectedEntryCount: 1,
        affectedEntryIds: [entry.id],
      },
    });
    expect(renameAudit[0]?.ip).toBeTruthy();

    const renameOutbox = await outboxEventsFor(source.id, 'tag.renamed');
    expect(renameOutbox).toHaveLength(1);
    expect(renameOutbox[0]?.payload).toMatchObject({
      tagId: source.id,
      name: renamedName,
      slug: source.slug,
      affectedEntryIds: [entry.id],
    });

    const merged = await request(app.getHttpServer())
      .post('/api/v1/admin/tags/merge')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT)
      .send({ sourceTagId: source.id, targetTagId: target.id });
    expect(merged.status).toBe(200);
    expect(merged.body.id).toBe(target.id);

    const mergeAudit = await auditEventsFor(target.id, AUDIT_ACTIONS.TAG_MERGED);
    expect(mergeAudit).toHaveLength(1);
    expect(mergeAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'tag',
      targetId: target.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        sourceTagId: source.id,
        targetTagId: target.id,
        sourceName: renamedName,
        targetName,
        name: targetName,
        slug: target.slug,
        affectedEntryCount: 2,
        affectedEntryIds: expect.arrayContaining([entry.id, targetEntry.id]),
      },
    });
    expect(
      ((mergeAudit[0]?.metadata.affectedEntryIds as string[] | undefined) ?? []).sort(),
    ).toEqual([entry.id, targetEntry.id].sort());

    const afterMerge = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(afterMerge.status).toBe(200);
    expect(afterMerge.body.tags).toHaveLength(1);
    expect(afterMerge.body.tags[0].id).toBe(target.id);

    const events = await db
      .select({ eventType: outboxEvents.eventType })
      .from(outboxEvents)
      .where(eq(outboxEvents.aggregateId, target.id));
    expect(events.map((event) => event.eventType)).toEqual(expect.arrayContaining(['tag.merged']));

    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/admin/tags/${target.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .set('User-Agent', TEST_USER_AGENT);
    expect(deleted.status).toBe(204);

    const deleteAudit = await auditEventsFor(target.id, AUDIT_ACTIONS.TAG_DELETED);
    expect(deleteAudit).toHaveLength(1);
    expect(deleteAudit[0]).toMatchObject({
      actorId: admin.id,
      targetType: 'tag',
      targetId: target.id,
      userAgent: TEST_USER_AGENT,
      metadata: {
        tagId: target.id,
        name: targetName,
        slug: target.slug,
        affectedEntryCount: 2,
        affectedEntryIds: expect.arrayContaining([entry.id, targetEntry.id]),
      },
    });

    const deleteOutbox = await outboxEventsFor(target.id, 'tag.deleted');
    expect(deleteOutbox).toHaveLength(1);
    expect(deleteOutbox[0]?.payload).toMatchObject({
      tagId: target.id,
      name: targetName,
      slug: target.slug,
      affectedEntryIds: expect.arrayContaining([entry.id, targetEntry.id]),
    });

    const afterDelete = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(afterDelete.status).toBe(200);
    expect(afterDelete.body.tags).toEqual([]);

    const afterDeleteTargetEntry = await request(app.getHttpServer())
      .get(`/api/v1/entries/${targetEntry.id}`)
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(afterDeleteTargetEntry.status).toBe(200);
    expect(afterDeleteTargetEntry.body.tags).toEqual([]);
  });
});
