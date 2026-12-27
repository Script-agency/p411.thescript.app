import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';

import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { Env } from '../src/config/env.schema';
import { users, type DatabaseSchema } from '../src/database/schema';
import { DRIZZLE, S3_CLIENT } from '../src/infrastructure/infrastructure.tokens';
import { MailService, type VerificationEmailPayload } from '../src/mail/mail.service';

const PASSWORD = 'StrongPass123!';
const NEW_PASSWORD = 'AnotherStrong456!';

const verificationMessages: VerificationEmailPayload[] = [];

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    verificationMessages.push(payload);
  }),
};

const storedObjects = new Map<string, { body: Buffer; contentType: string }>();

const fakeS3 = {
  send: vi.fn(async (command: unknown) => {
    if (command instanceof PutObjectCommand) {
      const input = command.input;
      const body = input.Body;

      if (!input.Bucket || !input.Key || !body) {
        throw new Error('Invalid put object command');
      }

      const buffer = Buffer.isBuffer(body) ? body : Buffer.from(body as Uint8Array);

      storedObjects.set(`${input.Bucket}/${input.Key}`, {
        body: buffer,
        contentType: input.ContentType ?? 'application/octet-stream',
      });

      return {};
    }

    if (command instanceof GetObjectCommand) {
      const input = command.input;
      const object = storedObjects.get(`${input.Bucket}/${input.Key}`);

      if (!object) {
        const error = new Error('NoSuchKey');
        error.name = 'NoSuchKey';
        throw error;
      }

      return {
        Body: Readable.from(object.body),
        ContentType: object.contentType,
      };
    }

    throw new Error('Unexpected S3 command');
  }),
};

function extractCookie(response: { headers: Record<string, unknown> }, name: string): string {
  const setCookie = response.headers['set-cookie'];
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  const prefix = `${name}=`;
  const cookie = cookies.find(
    (value): value is string => typeof value === 'string' && value.startsWith(prefix),
  );

  if (!cookie) {
    throw new Error(`${name} cookie is missing`);
  }

  return decodeURIComponent(cookie.slice(prefix.length).split(';')[0] ?? '');
}

describe('Profile settings (e2e)', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  const createdEmails: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MailService)
      .useValue(fakeMail)
      .overrideProvider(S3_CLIENT)
      .useValue(fakeS3)
      .compile();

    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useLogger(false);

    const config = app.get<ConfigService<Env, true>>(ConfigService);
    configureApp(app, config);

    await app.init();
    db = app.get(DRIZZLE);
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await db.delete(users).where(inArray(users.email, createdEmails));
    }

    await app?.close();
  });

  function uniqueEmail(): string {
    const email = `profile-${randomUUID()}@example.com`;
    createdEmails.push(email);
    return email;
  }

  async function createVerifiedUser(email: string): Promise<void> {
    verificationMessages.length = 0;

    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Profile Test' });

    expect(register.status).toBe(201);

    const token = verificationMessages.at(-1)?.token;

    if (!token) {
      throw new Error('Verification token is missing');
    }

    const verify = await request(app.getHttpServer())
      .post('/api/v1/auth/email/verify')
      .send({ token });

    expect(verify.status).toBe(204);
  }

  async function login(email: string): Promise<{
    accessToken: string;
    refreshToken: string;
    csrfToken: string;
    userId: string;
  }> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    expect(response.status).toBe(200);

    const csrfResponse = await request(app.getHttpServer()).get('/api/v1/health/live');
    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${response.body.accessToken as string}`);

    expect(me.status).toBe(200);

    return {
      accessToken: response.body.accessToken as string,
      refreshToken: extractCookie(response, 'refresh_token'),
      csrfToken: extractCookie(csrfResponse, 'csrf_token'),
      userId: me.body.id as string,
    };
  }

  it('reads and updates profile fields and theme', async () => {
    const email = uniqueEmail();
    await createVerifiedUser(email);
    const session = await login(email);

    const initial = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(initial.status).toBe(200);
    expect(initial.body.theme).toBe('dark');
    expect(initial.body.jobTitle).toBeNull();
    expect(initial.body.stack).toBeNull();

    const updated = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({
        displayName: 'Updated Profile',
        jobTitle: 'Engineer',
        stack: 'TypeScript, NestJS',
        theme: 'light',
      });

    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({
      displayName: 'Updated Profile',
      jobTitle: 'Engineer',
      stack: 'TypeScript, NestJS',
      theme: 'light',
    });

    const refreshed = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(refreshed.body).toMatchObject({
      displayName: 'Updated Profile',
      jobTitle: 'Engineer',
      stack: 'TypeScript, NestJS',
      theme: 'light',
    });

    const cleared = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ jobTitle: null, stack: '' });

    expect(cleared.status).toBe(200);
    expect(cleared.body.jobTitle).toBeNull();
    expect(cleared.body.stack).toBeNull();

    const darkTheme = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ theme: 'dark' });

    expect(darkTheme.status).toBe(200);
    expect(darkTheme.body.theme).toBe('dark');

    const systemTheme = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ theme: 'system' });

    expect(systemTheme.status).toBe(200);
    expect(systemTheme.body.theme).toBe('system');

    const invalidTheme = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ theme: 'sepia' });

    expect(invalidTheme.status).toBe(400);

    const empty = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({});

    expect(empty.status).toBe(400);
    expect(empty.body.code).toBe('EMPTY_PROFILE_UPDATE');

    const externalAvatar = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ avatarUrl: 'https://tracker.example/avatar.png' });

    expect(externalAvatar.status).toBe(400);
    expect(externalAvatar.body.code).toBe('VALIDATION_ERROR');

    const foreignAvatar = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({
        avatarUrl: '/api/v1/avatars/22222222-2222-4222-8222-222222222222?v=1234567890',
      });

    expect(foreignAvatar.status).toBe(400);
    expect(foreignAvatar.body.code).toBe('AVATAR_URL_NOT_ALLOWED');

    const ownAvatar = await request(app.getHttpServer())
      .patch('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ avatarUrl: `/api/v1/avatars/${session.userId}?v=1234567890` });

    expect(ownAvatar.status).toBe(200);
    expect(ownAvatar.body.avatarUrl).toBe(`/api/v1/avatars/${session.userId}?v=1234567890`);
  });

  it('uploads, serves and validates an avatar', async () => {
    const email = uniqueEmail();
    await createVerifiedUser(email);
    const session = await login(email);
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );

    const upload = await request(app.getHttpServer())
      .post('/api/v1/me/avatar')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .attach('avatar', png, { filename: 'avatar.png', contentType: 'image/png' });

    expect(upload.status).toBe(200);
    expect(upload.body.avatarUrl).toMatch(
      new RegExp(`^/api/v1/avatars/${session.userId}\\?v=\\d+$`),
    );

    const avatar = await request(app.getHttpServer()).get(`/api/v1/avatars/${session.userId}`);

    expect(avatar.status).toBe(200);
    expect(avatar.headers['content-type']).toContain('image/png');
    expect(avatar.headers['x-content-type-options']).toBe('nosniff');
    expect(avatar.headers['cache-control']).toBe('public, max-age=3600');
    expect(avatar.body.length).toBeGreaterThan(0);

    const versioned = await request(app.getHttpServer()).get(
      `/api/v1/avatars/${session.userId}?v=1234567890`,
    );
    expect(versioned.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const fakePng = await request(app.getHttpServer())
      .post('/api/v1/me/avatar')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .attach('avatar', Buffer.from('not really a png'), {
        filename: 'avatar.png',
        contentType: 'image/png',
      });

    expect(fakePng.status).toBe(400);
    expect(fakePng.body.code).toBe('AVATAR_INVALID_SIGNATURE');

    const invalid = await request(app.getHttpServer())
      .post('/api/v1/me/avatar')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .attach('avatar', Buffer.from('not an image'), {
        filename: 'avatar.txt',
        contentType: 'text/plain',
      });

    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('AVATAR_INVALID_TYPE');

    const tooLarge = await request(app.getHttpServer())
      .post('/api/v1/me/avatar')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .attach('avatar', Buffer.alloc(2 * 1024 * 1024 + 1), {
        filename: 'large.png',
        contentType: 'image/png',
      });

    expect(tooLarge.status).toBe(413);
  });

  it('changes password and revokes other sessions', async () => {
    const email = uniqueEmail();
    await createVerifiedUser(email);
    const first = await login(email);
    const second = await login(email);

    const wrongCurrent = await request(app.getHttpServer())
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .send({ currentPassword: 'WrongPass123!', newPassword: NEW_PASSWORD });

    expect(wrongCurrent.status).toBe(400);
    expect(wrongCurrent.body.code).toBe('INVALID_CURRENT_PASSWORD');

    const change = await request(app.getHttpServer())
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

    expect(change.status).toBe(204);

    const currentSession = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${first.accessToken}`);

    expect(currentSession.status).toBe(200);

    const otherSession = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${second.accessToken}`);

    expect(otherSession.status).toBe(401);

    const oldPasswordLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    expect(oldPasswordLogin.status).toBe(401);

    const newPasswordLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: NEW_PASSWORD });

    expect(newPasswordLogin.status).toBe(200);
  });
});
