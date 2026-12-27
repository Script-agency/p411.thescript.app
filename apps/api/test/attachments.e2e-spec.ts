import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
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
  attachments,
  auditLogs,
  entries,
  outboxEvents,
  users,
  type DatabaseSchema,
} from '../src/database/schema';
import { DRIZZLE, S3_CLIENT } from '../src/infrastructure/infrastructure.tokens';
import { MailService, type VerificationEmailPayload } from '../src/mail/mail.service';
import { QueueProducerService } from '../src/queue/queue-producer.service';
import { SYSTEM_JOB_NAMES } from '../src/queue/queue.constants';
import { SettingsService } from '../src/settings/settings.service';

const PASSWORD = 'StrongPass123!';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_BODY = Buffer.concat([PNG_SIGNATURE, Buffer.from('png-body')]);

const verificationMessages: VerificationEmailPayload[] = [];
const storedObjects = new Map<string, Buffer>();

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    verificationMessages.push(payload);
  }),
};

async function bodyToBuffer(body: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(body)) {
    return body;
  }

  if (
    body !== null &&
    typeof body === 'object' &&
    typeof (body as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] === 'function'
  ) {
    const chunks: Buffer[] = [];

    for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    return Buffer.concat(chunks);
  }

  return Buffer.from(body as Uint8Array);
}

const fakeS3 = {
  send: vi.fn(async (command: unknown) => {
    if (command instanceof PutObjectCommand) {
      const { Bucket, Key, Body } = command.input;

      if (!Bucket || !Key || !Body) {
        throw new Error('Invalid put object command');
      }

      const buffer = await bodyToBuffer(Body);
      storedObjects.set(`${Bucket}/${Key}`, buffer);
      return {};
    }

    if (command instanceof GetObjectCommand) {
      const { Bucket, Key } = command.input;

      if (!Bucket || !Key) {
        throw new Error('Invalid get object command');
      }

      const body = storedObjects.get(`${Bucket}/${Key}`);

      if (!body) {
        const error = new Error('NoSuchKey');
        (error as Error & { name: string }).name = 'NoSuchKey';
        throw error;
      }

      return { Body: Readable.from([body]), ContentLength: body.length };
    }

    if (command instanceof DeleteObjectCommand) {
      const { Bucket, Key } = command.input;

      if (!Bucket || !Key) {
        throw new Error('Invalid delete object command');
      }

      storedObjects.delete(`${Bucket}/${Key}`);
      return {};
    }

    throw new Error('Unexpected S3 command');
  }),
};

const fakeQueue = {
  enqueueSystemJob: vi.fn(async () => ({ id: 'test-job' })),
};

type TestUser = {
  id: string;
  accessToken: string;
};

describe('Attachments security (e2e)', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  let settingsService: SettingsService;
  const createdUserIds: string[] = [];
  const createdEntryIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue(fakeMail)
      .overrideProvider(S3_CLIENT)
      .useValue(fakeS3)
      .overrideProvider(QueueProducerService)
      .useValue(fakeQueue)
      .compile();

    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useLogger(false);

    const config = app.get<ConfigService<Env, true>>(ConfigService);
    configureApp(app, config);

    await app.init();
    db = app.get(DRIZZLE);
    settingsService = app.get(SettingsService);
  });

  afterAll(async () => {
    if (createdUserIds.length > 0 || createdEntryIds.length > 0) {
      const conditions: SQL[] = [];

      if (createdUserIds.length > 0) {
        conditions.push(inArray(auditLogs.actorId, createdUserIds));
      }

      if (createdEntryIds.length > 0) {
        conditions.push(inArray(auditLogs.targetId, createdEntryIds));
      }

      const auditWhere = conditions.length > 1 ? or(...conditions) : conditions[0];

      if (auditWhere) {
        await db.delete(auditLogs).where(auditWhere);
      }
    }

    if (createdEntryIds.length > 0) {
      await db.delete(outboxEvents).where(inArray(outboxEvents.aggregateId, createdEntryIds));
      await db.delete(entries).where(inArray(entries.id, createdEntryIds));
    }

    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }

    await app?.close();
  });

  async function createUser(label: string, admin = false): Promise<TestUser> {
    verificationMessages.length = 0;
    const email = `${label}-${randomUUID()}@example.com`;

    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Attachments Test' });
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

  async function createEntry(user: TestUser): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/entries')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        type: 'article',
        title: 'Attachment entry',
        description: 'Attachment entry description',
        bodyMd: '# Attachment entry',
      });
    expect(response.status).toBe(201);
    createdEntryIds.push(response.body.id as string);
    return response.body.id as string;
  }

  function upload(
    user: TestUser,
    entryId: string,
    buffer: Buffer,
    filename: string,
    contentType: string,
    idempotencyKey: string = randomUUID(),
  ) {
    return request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/attachments`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .set('Idempotency-Key', idempotencyKey)
      .attach('file', buffer, { filename, contentType });
  }

  function fetchContent(location: string) {
    return request(app.getHttpServer())
      .get(location)
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      });
  }

  function storedKeyForEntry(entryId: string): string | undefined {
    return [...storedObjects.keys()].find((key) => key.includes(`attachments/${entryId}/`));
  }

  async function contentStatus(location: string): Promise<number> {
    const response = await request(app.getHttpServer()).get(location);
    return response.status;
  }

  it('validates uploads, strips paths and enforces idempotency', async () => {
    const author = await createUser('attachment-author');
    const other = await createUser('attachment-other');
    const entryId = await createEntry(author);
    const idempotencyKey = randomUUID();

    const uploaded = await upload(
      author,
      entryId,
      PNG_BODY,
      '../../photo.png',
      'image/png',
      idempotencyKey,
    );
    expect(uploaded.status).toBe(201);
    expect(uploaded.body).toMatchObject({
      entryId,
      fileName: 'photo.png',
      kind: 'image',
      scanStatus: 'pending',
    });
    expect(fakeQueue.enqueueSystemJob).toHaveBeenCalledWith(
      SYSTEM_JOB_NAMES.ATTACHMENT_SCAN,
      expect.objectContaining({ attachmentId: uploaded.body.id, storageKey: expect.any(String) }),
      expect.objectContaining({ jobId: `attachment-scan-${uploaded.body.id as string}` }),
    );
    expect([...storedObjects.keys()].some((key) => key.includes(`attachments/${entryId}/`))).toBe(
      true,
    );

    const repeated = await upload(
      author,
      entryId,
      PNG_BODY,
      '../../photo.png',
      'image/png',
      idempotencyKey,
    );
    expect(repeated.status).toBe(201);
    expect(repeated.body.id).toBe(uploaded.body.id);
    expect(
      [...storedObjects.keys()].filter((key) => key.includes(`attachments/${entryId}/`)),
    ).toHaveLength(1);

    const reused = await upload(
      author,
      entryId,
      Buffer.concat([PNG_SIGNATURE, Buffer.from('different')]),
      'photo.png',
      'image/png',
      idempotencyKey,
    );
    expect(reused.status).toBe(409);
    expect(reused.body.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const unsupported = await upload(
      author,
      entryId,
      Buffer.from('text'),
      'file.exe',
      'text/plain',
    );
    expect(unsupported.status).toBe(415);
    expect(unsupported.body.code).toBe('UNSUPPORTED_FILE_TYPE');

    const wrongMime = await upload(author, entryId, PNG_BODY, 'photo.png', 'text/plain');
    expect(wrongMime.status).toBe(415);
    expect(wrongMime.body.code).toBe('FILE_MIME_NOT_ALLOWED');

    const wrongSignature = await upload(
      author,
      entryId,
      Buffer.from('not a png'),
      'photo.png',
      'image/png',
    );
    expect(wrongSignature.status).toBe(400);
    expect(wrongSignature.body.code).toBe('FILE_SIGNATURE_MISMATCH');

    const guest = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/attachments`)
      .set('Idempotency-Key', randomUUID())
      .attach('file', PNG_BODY, { filename: 'photo.png', contentType: 'image/png' });
    expect(guest.status).toBe(401);

    // Foreign drafts are hidden behind 404 so their existence is not leaked.
    const foreign = await upload(other, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(foreign.status).toBe(404);
    expect(foreign.body.code).toBe('ENTRY_NOT_FOUND');

    const admin = await createUser('attachment-admin', true);
    const adminForeignDraft = await upload(admin, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(adminForeignDraft.status).toBe(404);

    // A published entry is viewable but still not manageable for another user.
    const publicEntryId = await createEntry(author);
    const published = await request(app.getHttpServer())
      .post(`/api/v1/entries/${publicEntryId}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(published.status).toBe(200);

    const foreignPublished = await upload(other, publicEntryId, PNG_BODY, 'photo.png', 'image/png');
    expect(foreignPublished.status).toBe(403);
    expect(foreignPublished.body.code).toBe('ENTRY_FORBIDDEN');
  });

  it('lists attachments according to entry visibility and scan status', async () => {
    const author = await createUser('attachment-list-author');
    const entryId = await createEntry(author);
    const uploaded = await upload(author, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(uploaded.status).toBe(201);
    const attachmentId = uploaded.body.id as string;

    const authorList = await request(app.getHttpServer())
      .get(`/api/v1/entries/${entryId}/attachments`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(authorList.status).toBe(200);
    expect(authorList.body.items).toHaveLength(1);
    expect(authorList.body.items[0]).toMatchObject({
      id: attachmentId,
      scanStatus: 'pending',
    });

    const draftGuest = await request(app.getHttpServer()).get(
      `/api/v1/entries/${entryId}/attachments`,
    );
    expect(draftGuest.status).toBe(404);

    const draftLink = await request(app.getHttpServer()).get(
      `/api/v1/attachments/${attachmentId}/link`,
    );
    expect(draftLink.status).toBe(404);

    await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);

    const pendingGuest = await request(app.getHttpServer()).get(
      `/api/v1/entries/${entryId}/attachments`,
    );
    expect(pendingGuest.status).toBe(200);
    expect(pendingGuest.body.items).toEqual([]);

    await db
      .update(attachments)
      .set({ scanStatus: 'clean' })
      .where(eq(attachments.id, attachmentId));

    const cleanGuest = await request(app.getHttpServer()).get(
      `/api/v1/entries/${entryId}/attachments`,
    );
    expect(cleanGuest.status).toBe(200);
    expect(cleanGuest.body.items).toHaveLength(1);
    expect(cleanGuest.body.items[0].id).toBe(attachmentId);

    const cleanLink = await request(app.getHttpServer()).get(
      `/api/v1/attachments/${attachmentId}/link`,
    );
    expect(cleanLink.status).toBe(200);
    expect(cleanLink.body.url).toContain(`/api/v1/attachments/${attachmentId}/content?`);
  });

  it('serves only clean attachments through short signed links', async () => {
    const author = await createUser('attachment-download-author');
    const entryId = await createEntry(author);
    const uploaded = await upload(author, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(uploaded.status).toBe(201);
    const attachmentId = uploaded.body.id as string;

    const pending = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(pending.status).toBe(404);

    await db
      .update(attachments)
      .set({ scanStatus: 'clean' })
      .where(eq(attachments.id, attachmentId));

    const draftGuest = await request(app.getHttpServer()).get(
      `/api/v1/attachments/${attachmentId}`,
    );
    expect(draftGuest.status).toBe(404);

    const published = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(published.status).toBe(200);

    const link = await request(app.getHttpServer()).get(`/api/v1/attachments/${attachmentId}`);
    expect(link.status).toBe(302);
    expect(link.headers.location).toContain(`/api/v1/attachments/${attachmentId}/content?`);

    const content = await request(app.getHttpServer())
      .get(link.headers.location as string)
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(content.status).toBe(200);
    expect(content.headers['content-type']).toBe('application/octet-stream');
    expect(content.headers['content-disposition']).toMatch(/^attachment;/);
    expect(content.headers['x-content-type-options']).toBe('nosniff');
    expect(content.body).toEqual(PNG_BODY);

    const tampered = await request(app.getHttpServer()).get(
      (link.headers.location as string).replace(/signature=[^&]+/, 'signature=bad'),
    );
    expect(tampered.status).toBe(404);
    expect(tampered.body.code).toBe('ATTACHMENT_LINK_INVALID');

    await db
      .update(attachments)
      .set({ scanStatus: 'infected' })
      .where(eq(attachments.id, attachmentId));

    const infected = await request(app.getHttpServer()).get(`/api/v1/attachments/${attachmentId}`);
    expect(infected.status).toBe(404);
  });

  it('serves HTML and SVG attachments only as downloads', async () => {
    const author = await createUser('active-content');
    const entryId = await createEntry(author);
    const html = '<!doctype html><script>alert(1)</script>';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';

    const htmlUpload = await upload(author, entryId, Buffer.from(html), 'page.html', 'text/html');
    const svgUpload = await upload(author, entryId, Buffer.from(svg), 'image.svg', 'image/svg+xml');
    expect(htmlUpload.status).toBe(201);
    expect(svgUpload.status).toBe(201);

    await db
      .update(attachments)
      .set({ scanStatus: 'clean' })
      .where(inArray(attachments.id, [htmlUpload.body.id as string, svgUpload.body.id as string]));

    const published = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(published.status).toBe(200);

    for (const attachmentId of [htmlUpload.body.id as string, svgUpload.body.id as string]) {
      const link = await request(app.getHttpServer()).get(`/api/v1/attachments/${attachmentId}`);
      expect(link.status).toBe(302);

      const content = await request(app.getHttpServer()).get(link.headers.location as string);
      expect(content.status).toBe(200);
      expect(content.headers['content-type']).toBe('application/octet-stream');
      expect(content.headers['content-disposition']).toMatch(/^attachment;/);
      expect(content.headers['x-content-type-options']).toBe('nosniff');
    }
  });

  it('uses the platform file policy setting', async () => {
    const author = await createUser('attachment-policy-author');
    const entryId = await createEntry(author);
    const original = await settingsService.getSettings();

    try {
      await settingsService.updateSettings(
        { filePolicy: { allowedExtensions: ['png'] } },
        author.id,
      );

      const textFile = await upload(
        author,
        entryId,
        Buffer.from('plain text'),
        'notes.txt',
        'text/plain',
      );
      expect(textFile.status).toBe(415);
      expect(textFile.body.code).toBe('UNSUPPORTED_FILE_TYPE');

      const image = await upload(author, entryId, PNG_BODY, 'photo.png', 'image/png');
      expect(image.status).toBe(201);
    } finally {
      await settingsService.updateSettings(
        { filePolicy: { allowedExtensions: original.filePolicy.allowedExtensions } },
        author.id,
      );
    }
  });

  it('binds signed links to the viewer and rechecks access on every download', async () => {
    const author = await createUser('viewer-author');
    const admin = await createUser('viewer-admin', true);
    const reader = await createUser('viewer-reader');
    const entryId = await createEntry(author);
    const uploaded = await upload(author, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(uploaded.status).toBe(201);
    const attachmentId = uploaded.body.id as string;
    await db
      .update(attachments)
      .set({ scanStatus: 'clean' })
      .where(eq(attachments.id, attachmentId));

    // Author link works for an own draft.
    const authorDraftLink = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(authorDraftLink.status).toBe(302);
    const authorDraftUrl = authorDraftLink.headers.location as string;
    expect(authorDraftUrl).toContain(`viewer=${encodeURIComponent(`user:${author.id}`)}`);
    expect(await contentStatus(authorDraftUrl)).toBe(200);

    const draftGuestLink = await request(app.getHttpServer()).get(
      `/api/v1/attachments/${attachmentId}/link`,
    );
    expect(draftGuestLink.status).toBe(404);

    const published = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(published.status).toBe(200);

    const guestLink = await request(app.getHttpServer()).get(
      `/api/v1/attachments/${attachmentId}/link`,
    );
    expect(guestLink.status).toBe(200);
    const guestUrl = guestLink.body.url as string;
    expect(guestUrl).toContain('viewer=guest');

    const guestContent = await fetchContent(guestUrl);
    expect(guestContent.status).toBe(200);
    expect(guestContent.body).toEqual(PNG_BODY);

    const readerLink = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${reader.accessToken}`);
    expect(readerLink.status).toBe(302);
    const readerUrl = readerLink.headers.location as string;
    expect(readerUrl).toContain(`viewer=${encodeURIComponent(`user:${reader.id}`)}`);
    expect(await contentStatus(readerUrl)).toBe(200);

    const readerUploadPublished = await upload(reader, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(readerUploadPublished.status).toBe(403);
    expect(readerUploadPublished.body.code).toBe('ENTRY_FORBIDDEN');

    // A tampered viewer or a legacy link without a viewer is rejected.
    const tampered = guestUrl.replace(
      'viewer=guest',
      `viewer=${encodeURIComponent(`user:${author.id}`)}`,
    );
    const tamperedResponse = await request(app.getHttpServer()).get(tampered);
    expect(tamperedResponse.status).toBe(404);
    expect(tamperedResponse.body.code).toBe('ATTACHMENT_LINK_INVALID');

    const legacy = guestUrl.replace('&viewer=guest', '');
    const legacyResponse = await request(app.getHttpServer()).get(legacy);
    expect(legacyResponse.status).toBe(404);
    expect(legacyResponse.body.code).toBe('ATTACHMENT_LINK_INVALID');

    // Blocked and unverified viewers lose access even with a valid signature.
    const blockedReaderLink = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${reader.accessToken}`);
    expect(blockedReaderLink.status).toBe(302);
    const readerContentUrl = blockedReaderLink.headers.location as string;

    await db.update(users).set({ status: 'blocked' }).where(eq(users.id, reader.id));
    expect(await contentStatus(readerContentUrl)).toBe(404);

    await db
      .update(users)
      .set({ status: 'active', emailVerifiedAt: null })
      .where(eq(users.id, reader.id));
    expect(await contentStatus(readerContentUrl)).toBe(404);

    await db
      .update(users)
      .set({ status: 'active', emailVerifiedAt: new Date() })
      .where(eq(users.id, reader.id));
    expect(await contentStatus(readerContentUrl)).toBe(200);

    // Unpublish: guest and reader links stop working; the author link does not.
    const unpublish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/unpublish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(unpublish.status).toBe(200);
    expect(await contentStatus(guestUrl)).toBe(404);
    expect(await contentStatus(readerUrl)).toBe(404);
    expect(await contentStatus(authorDraftUrl)).toBe(200);

    const republish = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/publish`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(republish.status).toBe(200);
    expect(await contentStatus(guestUrl)).toBe(200);

    // Hide: guest/reader links stop working, author and admin links keep working.
    const hidden = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/hide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(hidden.status).toBe(200);
    expect(await contentStatus(guestUrl)).toBe(404);
    expect(await contentStatus(readerUrl)).toBe(404);

    const authorHiddenLink = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(authorHiddenLink.status).toBe(302);
    expect(await contentStatus(authorHiddenLink.headers.location as string)).toBe(200);

    const adminHiddenLink = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminHiddenLink.status).toBe(302);
    expect(await contentStatus(adminHiddenLink.headers.location as string)).toBe(200);

    const readerUploadHidden = await upload(reader, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(readerUploadHidden.status).toBe(404);

    const unhidden = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/unhide`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(unhidden.status).toBe(200);
    expect(await contentStatus(guestUrl)).toBe(200);

    // Delete: guest/reader links stop working; author and admin links keep working.
    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entryId}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleted.status).toBe(204);
    expect(await contentStatus(guestUrl)).toBe(404);
    expect(await contentStatus(readerUrl)).toBe(404);

    const authorDeletedLink = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(authorDeletedLink.status).toBe(302);
    expect(await contentStatus(authorDeletedLink.headers.location as string)).toBe(200);

    const adminDeletedLink = await request(app.getHttpServer())
      .get(`/api/v1/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${admin.accessToken}`);
    expect(adminDeletedLink.status).toBe(302);
    expect(await contentStatus(adminDeletedLink.headers.location as string)).toBe(200);

    const readerUploadDeleted = await upload(reader, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(readerUploadDeleted.status).toBe(404);
  });

  it('purges expired entries with their attachment objects and records audit/outbox', async () => {
    const author = await createUser('purge-author');
    const entryId = await createEntry(author);
    const uploaded = await upload(author, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(uploaded.status).toBe(201);
    const attachmentId = uploaded.body.id as string;
    await db
      .update(attachments)
      .set({ scanStatus: 'clean' })
      .where(eq(attachments.id, attachmentId));

    const storedKey = storedKeyForEntry(entryId);
    expect(storedKey).toBeDefined();

    const deleted = await request(app.getHttpServer())
      .delete(`/api/v1/entries/${entryId}`)
      .set('Authorization', `Bearer ${author.accessToken}`);
    expect(deleted.status).toBe(204);

    await db
      .update(entries)
      .set({ deletedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) })
      .where(eq(entries.id, entryId));

    const expired = await request(app.getHttpServer())
      .post(`/api/v1/entries/${entryId}/restore`)
      .set('Authorization', `Bearer ${author.accessToken}`)
      .set('User-Agent', 'attachments-e2e-agent');
    expect(expired.status).toBe(410);
    expect(expired.body.code).toBe('ENTRY_RESTORE_WINDOW_EXPIRED');

    expect(
      await db.select({ id: entries.id }).from(entries).where(eq(entries.id, entryId)),
    ).toEqual([]);
    expect(
      await db
        .select({ id: attachments.id })
        .from(attachments)
        .where(eq(attachments.entryId, entryId)),
    ).toEqual([]);
    expect(storedKey ? storedObjects.has(storedKey) : false).toBe(false);

    const purgedAudit = await db
      .select()
      .from(auditLogs)
      .where(
        and(eq(auditLogs.targetId, entryId), eq(auditLogs.action, AUDIT_ACTIONS.ENTRY_PURGED)),
      );
    expect(purgedAudit).toHaveLength(1);
    expect(purgedAudit[0]).toMatchObject({
      actorId: author.id,
      targetType: 'entry',
      targetId: entryId,
      userAgent: 'attachments-e2e-agent',
      metadata: {
        authorId: author.id,
        previousStatus: 'deleted',
        deletedFromStatus: 'draft',
        attachmentCount: 1,
      },
    });

    const outbox = await db
      .select()
      .from(outboxEvents)
      .where(
        and(eq(outboxEvents.aggregateId, entryId), eq(outboxEvents.eventType, 'entry.deleted')),
      );
    expect(outbox).toHaveLength(2);
  });
});
