import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { Env } from '../src/config/env.schema';
import {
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
    if (createdUserIds.length > 0) {
      await db.delete(entries).where(inArray(entries.authorId, createdUserIds));
    }

    if (createdCategoryIds.length > 0) {
      await db
        .update(categories)
        .set({ parentId: null })
        .where(inArray(categories.id, createdCategoryIds));
      await db.delete(categories).where(inArray(categories.id, createdCategoryIds));
    }

    if (createdTagIds.size > 0) {
      const tagIds = [...createdTagIds];
      await db.delete(outboxEvents).where(inArray(outboxEvents.aggregateId, tagIds));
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

    return response.body as {
      id: string;
      tags: Array<{ id: string; name: string; slug: string }>;
    };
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

    const childSlug = `child-${randomUUID().slice(0, 8)}`;
    const childResponse = await request(app.getHttpServer())
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ name: 'Дочерняя категория', slug: childSlug, parentId: root.id, sortOrder: 1 });
    expect(childResponse.status).toBe(201);
    expect(childResponse.body.parentId).toBe(root.id);
    const child = childResponse.body as { id: string };
    createdCategoryIds.push(child.id);

    const autoSlugSuffix = randomUUID().slice(0, 8);
    const autoSlugResponse = await request(app.getHttpServer())
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${admin.accessToken}`)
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
      .send({ parentId: child.id });
    expect(cycle.status).toBe(409);
    expect(cycle.body.code).toBe('CATEGORY_CYCLE');

    const conflict = await request(app.getHttpServer())
      .post('/api/v1/admin/categories')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ name: 'Duplicate', slug });
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('CATEGORY_SLUG_CONFLICT');

    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/admin/categories/${child.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ name: 'Переименованная категория', sortOrder: 5 });
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe('Переименованная категория');
    expect(renamed.body.sortOrder).toBe(5);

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
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(hasChildren.status).toBe(409);
    expect(hasChildren.body.code).toBe('CATEGORY_HAS_CHILDREN');

    const entry = await createEntry(admin, {
      title: `Category entry ${randomUUID()}`,
      categoryId: child.id,
      tags: [],
    });

    const hasEntries = await request(app.getHttpServer())
      .delete(`/api/v1/admin/categories/${child.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(hasEntries.status).toBe(409);
    expect(hasEntries.body.code).toBe('CATEGORY_HAS_ENTRIES');

    await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);

    await db.update(entries).set({ categoryId: null }).where(eq(entries.id, entry.id));

    const moveToRoot = await request(app.getHttpServer())
      .patch(`/api/v1/admin/categories/${child.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ parentId: null });
    expect(moveToRoot.status).toBe(200);
    expect(moveToRoot.body.parentId).toBeNull();

    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/admin/categories/${child.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(deleted.status).toBe(204);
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

    const forbidden = await request(app.getHttpServer())
      .patch(`/api/v1/admin/tags/${source.id}`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ name: 'forbidden' });
    expect(forbidden.status).toBe(403);

    const renamedName = `renamed-${suffix}`;
    const renamed = await request(app.getHttpServer())
      .patch(`/api/v1/admin/tags/${source.id}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ name: renamedName });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ id: source.id, name: renamedName });
    createdTagIds.add(renamed.body.id as string);

    const merged = await request(app.getHttpServer())
      .post('/api/v1/admin/tags/merge')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ sourceTagId: source.id, targetTagId: target.id });
    expect(merged.status).toBe(200);
    expect(merged.body.id).toBe(target.id);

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
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(deleted.status).toBe(204);

    const afterDelete = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(afterDelete.status).toBe(200);
    expect(afterDelete.body.tags).toEqual([]);
  });
});
