import { randomUUID } from 'node:crypto';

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
import { DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import { MailService, type VerificationEmailPayload } from '../src/mail/mail.service';

const PASSWORD = 'StrongPass123!';

const verificationMessages: VerificationEmailPayload[] = [];

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    verificationMessages.push(payload);
  }),
};

describe('Login protection (e2e)', () => {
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

    await app?.close();
  });

  function uniqueEmail(prefix = 'login-protection'): string {
    const email = `${prefix}-${randomUUID()}@example.com`;
    createdEmails.push(email);
    return email;
  }

  async function createVerifiedUser(email: string): Promise<void> {
    verificationMessages.length = 0;

    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: PASSWORD, displayName: 'Login Protection' });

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

  it('blocks login after repeated failures and returns Retry-After', async () => {
    const email = uniqueEmail();
    await createVerifiedUser(email);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'WrongPass123!' });

      expect(response.status).toBe(401);
      expect(response.body.code).toBe('INVALID_CREDENTIALS');
    }

    const blocked = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('LOGIN_BLOCKED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('resets failure counters after a successful login', async () => {
    const email = uniqueEmail();
    await createVerifiedUser(email);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'WrongPass123!' });
    }

    const success = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    expect(success.status).toBe(200);

    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'WrongPass123!' });

      expect(response.status).toBe(401);
    }
  });

  it('does not let failures from one IP lock the account for another IP', async () => {
    const email = uniqueEmail('ip-scope');
    const attackerIp = '198.51.100.10';
    const legitimateIp = '203.0.113.20';
    await createVerifiedUser(email);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', attackerIp)
        .send({ email, password: 'WrongPass123!' });

      expect(response.status).toBe(401);
    }

    const attackerBlocked = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', attackerIp)
      .send({ email, password: PASSWORD });

    expect(attackerBlocked.status).toBe(429);
    expect(attackerBlocked.body.code).toBe('LOGIN_BLOCKED');

    const legitimate = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', legitimateIp)
      .send({ email, password: PASSWORD });

    expect(legitimate.status).toBe(200);
  });

  it('does not globally lock an account during distributed failures from different IPs', async () => {
    const email = uniqueEmail('distributed');
    await createVerifiedUser(email);

    for (let index = 0; index < 5; index += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', `198.51.100.${index + 1}`)
        .send({ email, password: 'WrongPass123!' });

      expect(response.status).toBe(401);
    }

    const legitimate = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.99')
      .send({ email, password: PASSWORD });

    expect(legitimate.status).toBe(200);
  });

  it('blocks unknown emails in the same way as existing ones', async () => {
    const email = uniqueEmail('unknown-login');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'WrongPass123!' });

      expect(response.status).toBe(401);
      expect(response.body.code).toBe('INVALID_CREDENTIALS');
    }

    const blocked = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('LOGIN_BLOCKED');
  });
});
