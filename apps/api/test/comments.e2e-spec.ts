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
import { entries, users, type DatabaseSchema } from '../src/database/schema';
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

describe('Comments (e2e)', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  const createdUserIds: string[] = [];
  const createdEntryIds: string[] = [];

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
    if (createdEntryIds.length > 0) {
      await db.delete(entries).where(inArray(entries.id, createdEntryIds));
    }

    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    await app?.close();
  });

  async function createUser(label: string): Promise<TestUser> {
    verificationMessages.length = 0;
    const email = `${label}-${randomUUID()}@example.com`;

    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Comments Test' });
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
    return user;
  }

  async function createEntry(user: TestUser, publish = true): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        type: 'article',
        title: 'Comment entry',
        description: 'Comment entry description',
        bodyMd: '# Comment entry',
      });
    expect(response.status).toBe(201);
    createdEntryIds.push(response.body.id as string);

    if (publish) {
      const published = await request(app.getHttpServer())
        .post(`/api/v1/entries/${response.body.id as string}/publish`)
        .set('Authorization', `Bearer ${user.accessToken}`);
      expect(published.status).toBe(200);
    }

    return response.body.id as string;
  }

  function createComment(user: TestUser, entryId: string, bodyMd: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/comments`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ bodyMd });
  }

  it('lists comments publicly and rejects guest creation', async () => {
    const author = await createUser('comment-list');
    const entryId = await createEntry(author);
    const created = await createComment(author, entryId, 'Первый **комментарий**');
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      entryId,
      authorId: author.id,
      bodyMd: 'Первый **комментарий**',
      status: 'visible',
      author: { id: author.id, displayName: 'Comments Test' },
    });

    const guestList = await request(app.getHttpServer()).get(`/api/v1/entries/${entryId}/comments`);
    expect(guestList.status).toBe(200);
    expect(guestList.body.items).toHaveLength(1);
    expect(guestList.body.pagination.total).toBe(1);

    const guestCreate = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/comments`)
      .send({ bodyMd: 'guest comment' });
    expect(guestCreate.status).toBe(401);

    const draftEntryId = await createEntry(author, false);
    const draftGuestList = await request(app.getHttpServer()).get(
      `/api/v1/entries/${draftEntryId}/comments`,
    );
    expect(draftGuestList.status).toBe(404);
  });

  it('creates, validates, edits and soft deletes own comments', async () => {
    const author = await createUser('comment-owner');
    const other = await createUser('comment-other');
    const entryId = await createEntry(author);

    const empty = await createComment(author, entryId, '   ');
    expect(empty.status).toBe(400);

    const unsafe = await createComment(author, entryId, '<script>alert(1)</script>');
    expect(unsafe.status).toBe(400);
    expect(unsafe.body.code).toBe('UNSAFE_MARKDOWN_HTML');

    const created = await createComment(author, entryId, 'Исходный текст');
    expect(created.status).toBe(201);
    const commentId = created.body.id as string;

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/comments/${commentId}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ bodyMd: 'Обновлённый **текст**' });
    expect(updated.status).toBe(200);
    expect(updated.body.bodyMd).toBe('Обновлённый **текст**');

    const foreignUpdate = await request(app.getHttpServer())
      .patch(`/api/v1/comments/${commentId}`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ bodyMd: 'Чужое изменение' });
    expect(foreignUpdate.status).toBe(403);

    const foreignDelete = await request(app.getHttpServer())
      .delete(`/api/v1/comments/${commentId}`)
      .set('Authorization', `Bearer ${other.accessToken}`);
    expect(foreignDelete.status).toBe(403);

    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/comments/${commentId}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleted.status).toBe(204);

    const list = await request(app.getHttpServer()).get(`/api/v1/entries/${entryId}/comments`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(0);

    const updateDeleted = await request(app.getHttpServer())
      .patch(`/api/v1/comments/${commentId}`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .send({ bodyMd: 'После удаления' });
    expect(updateDeleted.status).toBe(404);
  });

  it('lets an administrator moderate public comments but not drafts', async () => {
    const author = await createUser('comment-moderation');
    const admin = await createUser('comment-admin');
    await db.update(users).set({ globalRole: 'admin' }).where(eq(users.id, admin.id));

    const publicEntryId = await createEntry(author);
    const publicComment = await createComment(author, publicEntryId, 'Публичный комментарий');
    expect(publicComment.status).toBe(201);

    const adminDelete = await request(app.getHttpServer())
      .delete(`/api/v1/comments/${publicComment.body.id as string}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDelete.status).toBe(204);

    const draftEntryId = await createEntry(author, false);
    const draftComment = await createComment(author, draftEntryId, 'Комментарий черновика');
    expect(draftComment.status).toBe(201);

    const adminDraftDelete = await request(app.getHttpServer())
      .delete(`/api/v1/comments/${draftComment.body.id as string}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDraftDelete.status).toBe(403);

    const adminPublicEdit = await request(app.getHttpServer())
      .patch(`/api/v1/comments/${draftComment.body.id as string}`)
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ bodyMd: 'Административное изменение' });
    expect(adminPublicEdit.status).toBe(403);
  });

  it('paginates visible comments', async () => {
    const author = await createUser('comment-pagination');
    const entryId = await createEntry(author);

    for (const body of ['one', 'two', 'three']) {
      const response = await createComment(author, entryId, body);
      expect(response.status).toBe(201);
    }

    const firstPage = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entryId}/comments`)
      .query({ page: 1, pageSize: 2 });
    expect(firstPage.status).toBe(200);
    expect(firstPage.body.items).toHaveLength(2);
    expect(firstPage.body.pagination).toMatchObject({ total: 3, totalPages: 2 });

    const secondPage = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entryId}/comments`)
      .query({ page: 2, pageSize: 2 });
    expect(secondPage.status).toBe(200);
    expect(secondPage.body.items).toHaveLength(1);
  });
});
