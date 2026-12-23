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
import { categories, entries, tags, users, type DatabaseSchema } from '../src/database/schema';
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

    return response.body as EntryBody;
  }

  async function publishEntry(user: TestUser, entryId: string): Promise<void> {
    const response = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/publish`)
      .set('Authorization', `Bearer ${user.accessToken}`);

    expect(response.status).toBe(200);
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
    expect(otherPatch.status).toBe(403);

    const otherDelete = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherDelete.status).toBe(403);

    const otherPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/publish`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(otherPublish.status).toBe(403);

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

    const repeatedPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${first.id}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(repeatedPublish.status).toBe(200);
    expect(repeatedPublish.body.id).toBe(first.id);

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
    expect(adminDraftPatch.status).toBe(403);

    const adminDraftPublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${draft.id}/publish`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDraftPublish.status).toBe(403);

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

    const adminRestore = await request(app.getHttpServer())
      .post(`/api/v1/entries/${draft.id}/restore`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminRestore.status).toBe(200);
    expect(adminRestore.body.status).toBe('published');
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
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleted.status).toBe(204);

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
    expect(otherRestore.status).toBe(403);

    const restored = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/restore`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(restored.status).toBe(200);
    expect(restored.body.status).toBe('published');
    expect(restored.body.deletedAt).toBeNull();

    const publicAfterRestore = await request(app.getHttpServer()).get(
      `/api/v1/entries/${entry.id}`,
    );
    expect(publicAfterRestore.status).toBe(200);

    const deleteAgain = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleteAgain.status).toBe(204);

    await db
      .update(entries)
      .set({ deletedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) })
      .where(eq(entries.id, entry.id));

    const expired = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entry.id}/restore`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(expired.status).toBe(410);
    expect(expired.body.code).toBe('ENTRY_RESTORE_WINDOW_EXPIRED');

    const purged = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entry.id}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(purged.status).toBe(404);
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
