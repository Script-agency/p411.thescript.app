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
import type { Env } from '../src/config/env.schema';
import { passwordResetTokens, users, type DatabaseSchema } from '../src/database/schema';
import { DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import {
  MailService,
  type PasswordResetEmailPayload,
  type VerificationEmailPayload,
} from '../src/mail/mail.service';

const PASSWORD = 'StrongPass123!';
const NEW_PASSWORD = 'NewStrongPass456!';
const TEST_RESET_IP = `10.${Math.floor(Math.random() * 250) + 1}.${
  Math.floor(Math.random() * 250) + 1
}.${Math.floor(Math.random() * 250) + 1}`;

const verificationMessages: VerificationEmailPayload[] = [];
const resetMessages: PasswordResetEmailPayload[] = [];

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    verificationMessages.push(payload);
  }),
  sendPasswordResetEmail: vi.fn(async (payload: PasswordResetEmailPayload) => {
    resetMessages.push(payload);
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

  const rawValue = cookie.slice(prefix.length).split(';')[0] ?? '';
  return decodeURIComponent(rawValue);
}

describe('Password reset flow (e2e)', () => {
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
    const email = `reset-${randomUUID()}@example.com`;
    createdEmails.push(email);
    return email;
  }

  async function createVerifiedUser(email: string): Promise<void> {
    verificationMessages.length = 0;

    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Reset Test' });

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

  async function login(
    email: string,
    password = PASSWORD,
  ): Promise<{
    accessToken: string;
    refreshToken: string;
    csrfToken: string;
  }> {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password });

    expect(response.status).toBe(200);

    const csrfResponse = await request(app.getHttpServer()).get('/api/v1/health/live');

    return {
      accessToken: response.body.accessToken as string,
      refreshToken: extractCookie(response, 'refresh_token'),
      csrfToken: extractCookie(csrfResponse, 'csrf_token'),
    };
  }

  async function requestReset(email: string): Promise<string> {
    resetMessages.length = 0;

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/password/forgot')
      .send({ email });

    expect(response.status).toBe(202);

    const token = resetMessages.at(-1)?.token;

    if (!token) {
      throw new Error('Password reset token is missing');
    }

    return token;
  }

  it('requests reset without revealing account existence', async () => {
    const unknownEmail = `unknown-${randomUUID()}@example.com`;

    resetMessages.length = 0;

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/password/forgot')
      .send({ email: unknownEmail });

    expect(response.status).toBe(202);
    expect(resetMessages).toHaveLength(0);
  });

  it('stores only a hashed reset token and sends an email', async () => {
    const email = uniqueEmail();
    await createVerifiedUser(email);

    const token = await requestReset(email);
    const [stored] = await db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, hashToken(token)))
      .limit(1);

    expect(stored).toBeDefined();
    expect(stored?.tokenHash).not.toBe(token);
    expect(stored?.usedAt).toBeNull();
    expect(stored?.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(resetMessages.at(-1)?.to).toBe(email);
  });

  it('resets password, revokes sessions and invalidates the token', async () => {
    const email = uniqueEmail();
    await createVerifiedUser(email);
    const session = await login(email);
    const token = await requestReset(email);

    const reset = await request(app.getHttpServer())
      .post('/api/v1/auth/password/reset')
      .set('X-Forwarded-For', TEST_RESET_IP)
      .send({ token, newPassword: NEW_PASSWORD });

    expect(reset.status).toBe(204);

    const oldAccess = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(oldAccess.status).toBe(401);

    const oldRefresh = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refresh_token=${session.refreshToken}`, `csrf_token=${session.csrfToken}`])
      .set('x-csrf-token', session.csrfToken);

    expect(oldRefresh.status).toBe(401);

    const oldPassword = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    expect(oldPassword.status).toBe(401);

    const newPassword = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: NEW_PASSWORD });

    expect(newPassword.status).toBe(200);

    const reuse = await request(app.getHttpServer())
      .post('/api/v1/auth/password/reset')
      .set('X-Forwarded-For', TEST_RESET_IP)
      .send({ token, newPassword: NEW_PASSWORD });

    expect(reuse.status).toBe(400);
    expect(reuse.body.code).toBe('PASSWORD_RESET_TOKEN_INVALID');
  });

  it('rejects an expired reset token', async () => {
    const email = uniqueEmail();
    await createVerifiedUser(email);
    const token = await requestReset(email);

    await db
      .update(passwordResetTokens)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(passwordResetTokens.tokenHash, hashToken(token)));

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/password/reset')
      .set('X-Forwarded-For', TEST_RESET_IP)
      .send({ token, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe('PASSWORD_RESET_TOKEN_INVALID');
  });

  it('rate limits password reset requests', async () => {
    const email = `forgot-limit-${randomUUID()}@example.com`;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/password/forgot')
        .send({ email });

      expect(response.status).toBe(202);
    }

    const limited = await request(app.getHttpServer())
      .post('/api/v1/auth/password/forgot')
      .send({ email });

    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
  });

  it('rate limits password reset attempts by IP', async () => {
    const forwardedIp = `10.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}.${Math.floor(Math.random() * 250) + 1}`;

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/password/reset')
        .set('X-Forwarded-For', forwardedIp)
        .send({ token: 'invalid-token-for-rate-limit', newPassword: NEW_PASSWORD });

      expect(response.status).toBe(400);
    }

    const limited = await request(app.getHttpServer())
      .post('/api/v1/auth/password/reset')
      .set('X-Forwarded-For', forwardedIp)
      .send({ token: 'invalid-token-for-rate-limit', newPassword: NEW_PASSWORD });

    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
  });
});
