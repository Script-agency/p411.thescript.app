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
import { hashToken } from '../src/auth/auth.tokens';
import { RateLimitService } from '../src/common/rate-limit/rate-limit.service';
import { PasswordService } from '../src/auth/password.service';
import type { Env } from '../src/config/env.schema';
import { emailVerificationTokens, users, type DatabaseSchema } from '../src/database/schema';
import { DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import { MailService, type VerificationEmailPayload } from '../src/mail/mail.service';

const sentMessages: VerificationEmailPayload[] = [];

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    sentMessages.push(payload);
  }),
};

describe('Auth registration flow (e2e)', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  const createdEmails: string[] = [];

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
    if (createdEmails.length > 0) {
      await db.delete(users).where(inArray(users.email, createdEmails));
    }

    await app.close();
  });

  function uniqueEmail(): string {
    const email = `auth-${randomUUID()}@example.com`;
    createdEmails.push(email);
    return email;
  }

  async function registerUser(email: string, password = 'StrongPass123!'): Promise<string> {
    sentMessages.length = 0;

    const response = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      email,
      password,
      displayName: 'Auth Test',
    });

    expect(response.status).toBe(201);

    const message = sentMessages.at(-1);

    if (!message) {
      throw new Error('Verification email was not sent');
    }

    return message.token;
  }

  it('registers a user, stores Argon2id hash and hashed verification token', async () => {
    const email = uniqueEmail();
    const token = await registerUser(email);

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const [tokenRow] = await db
      .select()
      .from(emailVerificationTokens)
      .where(eq(emailVerificationTokens.tokenHash, hashToken(token)))
      .limit(1);

    expect(user).toBeDefined();
    expect(user?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await app.get(PasswordService).verify(user?.passwordHash ?? '', 'StrongPass123!')).toBe(
      true,
    );
    expect(tokenRow).toBeDefined();
    expect(tokenRow?.tokenHash).not.toBe(token);
    expect(tokenRow?.usedAt).toBeNull();
    expect(tokenRow?.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(sentMessages.at(-1)?.to).toBe(email);
  });

  it('does not roll back registration when the verification email cannot be sent', async () => {
    const email = uniqueEmail();
    sentMessages.length = 0;
    fakeMail.sendVerificationEmail.mockRejectedValueOnce(new Error('SMTP unavailable'));

    const response = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      email,
      password: 'StrongPass123!',
      displayName: 'Mail Failure',
    });

    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({ email });

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    expect(user).toBeDefined();
    expect(user?.emailVerifiedAt).toBeNull();
    expect(sentMessages).toHaveLength(0);

    const tokens = await db
      .select({ id: emailVerificationTokens.id })
      .from(emailVerificationTokens)
      .where(eq(emailVerificationTokens.userId, user?.id ?? ''));
    expect(tokens.length).toBeGreaterThanOrEqual(1);
  });

  it('rejects duplicate email case-insensitively', async () => {
    const email = uniqueEmail();
    await registerUser(email);

    const response = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      email: email.toUpperCase(),
      password: 'StrongPass123!',
      displayName: 'Duplicate',
    });

    expect(response.status).toBe(409);
    expect(response.body.code).toBe('EMAIL_ALREADY_REGISTERED');
  });

  it('rejects weak passwords', async () => {
    const response = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      email: uniqueEmail(),
      password: 'short',
      displayName: 'Weak Password',
    });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
  });

  it('verifies an email and invalidates the token', async () => {
    const email = uniqueEmail();
    const token = await registerUser(email);

    const verifyResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/email/verify')
      .send({ token });

    expect(verifyResponse.status).toBe(204);

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    expect(user?.emailVerifiedAt).not.toBeNull();

    const reused = await request(app.getHttpServer())
      .post('/api/v1/auth/email/verify')
      .send({ token });

    expect(reused.status).toBe(400);
    expect(reused.body.code).toBe('EMAIL_VERIFICATION_TOKEN_INVALID');

    const invalid = await request(app.getHttpServer())
      .post('/api/v1/auth/email/verify')
      .send({ token: 'not-a-valid-verification-token' });

    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('EMAIL_VERIFICATION_TOKEN_INVALID');
  });

  it('resends a new token and invalidates the previous unused token', async () => {
    const email = uniqueEmail();
    const firstToken = await registerUser(email);

    sentMessages.length = 0;

    const resendResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/email/resend')
      .send({ email });

    expect(resendResponse.status).toBe(204);
    expect(sentMessages).toHaveLength(1);

    const secondToken = sentMessages.at(-1)?.token;
    expect(secondToken).toBeDefined();
    expect(secondToken).not.toBe(firstToken);

    const oldTokenResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/email/verify')
      .send({ token: firstToken });

    expect(oldTokenResponse.status).toBe(400);

    const newTokenResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/email/verify')
      .send({ token: secondToken });

    expect(newTokenResponse.status).toBe(204);
  });

  it('does not reveal whether an unregistered email exists on resend', async () => {
    sentMessages.length = 0;
    const email = `unknown-${randomUUID()}@example.com`;

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/email/resend')
      .send({ email });

    expect(response.status).toBe(204);
    expect(sentMessages).toHaveLength(0);
  });

  it('enforces fixed-window rate limits in Redis', async () => {
    const rateLimit = app.get(RateLimitService);
    const key = `test:${randomUUID()}`;

    expect((await rateLimit.consume(key, 2, 60)).allowed).toBe(true);
    expect((await rateLimit.consume(key, 2, 60)).allowed).toBe(true);

    const limited = await rateLimit.consume(key, 2, 60);

    expect(limited.allowed).toBe(false);
    expect(limited.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('rate limits repeated resend requests', async () => {
    const email = `limited-${randomUUID()}@example.com`;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/email/resend')
        .send({ email });

      expect(response.status).toBe(204);
    }

    const limited = await request(app.getHttpServer())
      .post('/api/v1/auth/email/resend')
      .send({ email });

    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
  });
});
