import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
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
import { attachments, entries, users, type DatabaseSchema } from '../src/database/schema';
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

const fakeS3 = {
  send: vi.fn(async (command: unknown) => {
    if (command instanceof PutObjectCommand) {
      const { Bucket, Key, Body } = command.input;

      if (!Bucket || !Key || !Body) {
        throw new Error('Invalid put object command');
      }

      const buffer = Buffer.isBuffer(Body) ? Body : Buffer.from(Body as Uint8Array);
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

    const foreign = await upload(other, entryId, PNG_BODY, 'photo.png', 'image/png');
    expect(foreign.status).toBe(403);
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
});
