import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { hashToken } from '../src/auth/auth.tokens';
import type { Env } from '../src/config/env.schema';
import { refreshSessions, users, type DatabaseSchema } from '../src/database/schema';
import { DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import { MailService, type VerificationEmailPayload } from '../src/mail/mail.service';

const PASSWORD = 'StrongPass123!';
const USER_AGENT = 'vitest-session-agent';

const sentMessages: VerificationEmailPayload[] = [];

const fakeMail = {
  sendVerificationEmail: vi.fn(async (payload: VerificationEmailPayload) => {
    sentMessages.push(payload);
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

describe('Auth sessions (e2e)', () => {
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
    const email = `session-${randomUUID()}@example.com`;
    createdEmails.push(email);
    return email;
  }

  async function registerUser(email: string, verify = true): Promise<void> {
    sentMessages.length = 0;

    const registerResponse = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      email,
      password: PASSWORD,
      displayName: 'Session Test',
    });

    expect(registerResponse.status).toBe(201);

    if (verify) {
      const token = sentMessages.at(-1)?.token;

      if (!token) {
        throw new Error('Verification email was not sent');
      }

      const verifyResponse = await request(app.getHttpServer())
        .post('/api/v1/auth/email/verify')
        .send({ token });

      expect(verifyResponse.status).toBe(204);
    }
  }

  async function csrfToken(): Promise<string> {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live');
    return extractCookie(response, 'csrf_token');
  }

  async function login(email: string): Promise<{
    accessToken: string;
    refreshToken: string;
    csrfToken: string;
    userId: string;
    sessionId: string;
  }> {
    const loginResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('User-Agent', USER_AGENT)
      .send({ email, password: PASSWORD });

    expect(loginResponse.status).toBe(200);

    const accessToken = loginResponse.body.accessToken as string;
    const refreshToken = extractCookie(loginResponse, 'refresh_token');
    const decoded = app.get(JwtService).decode(accessToken) as {
      sub: string;
      sid: string;
    };

    return {
      accessToken,
      refreshToken,
      csrfToken: await csrfToken(),
      userId: decoded.sub,
      sessionId: decoded.sid,
    };
  }

  function refreshWith(token: string, csrf: string): request.Test {
    return request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refresh_token=${token}`, `csrf_token=${csrf}`])
      .set('x-csrf-token', csrf);
  }

  it('logs in, issues an access token and sets a refresh cookie', async () => {
    const email = uniqueEmail();
    await registerUser(email);

    const session = await login(email);
    const decoded = app.get(JwtService).decode(session.accessToken) as {
      sub: string;
      sid: string;
      iat: number;
      exp: number;
    };

    expect(decoded.sub).toBe(session.userId);
    expect(decoded.sid).toBe(session.sessionId);
    expect(decoded.exp - decoded.iat).toBeLessThanOrEqual(900);

    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(me.status).toBe(200);
    expect(me.body.email).toBe(email);
    expect(me.body.emailVerifiedAt).not.toBeNull();
    expect(me.body.passwordHash).toBeUndefined();

    const [storedSession] = await db
      .select()
      .from(refreshSessions)
      .where(eq(refreshSessions.id, session.sessionId))
      .limit(1);

    expect(storedSession?.tokenHash).not.toBe(session.refreshToken);
    expect(storedSession?.tokenHash).toBe(hashToken(session.refreshToken.split('.')[1] ?? ''));
    expect(storedSession?.userAgent).toBe(USER_AGENT);
    expect(storedSession?.ip).toBeTruthy();
    expect(storedSession?.revokedAt).toBeNull();
  });

  it('sets HttpOnly, SameSite and auth-scoped refresh cookie', async () => {
    const email = uniqueEmail();
    await registerUser(email);

    const loginResponse = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    const setCookie = loginResponse.headers['set-cookie'];
    const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
    const refreshCookie = cookies.find(
      (value): value is string => typeof value === 'string' && value.startsWith('refresh_token='),
    );

    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('SameSite=Lax');
    expect(refreshCookie).toContain('Path=/api/v1/auth');
  });

  it('rejects invalid credentials and unverified accounts', async () => {
    const email = uniqueEmail();
    await registerUser(email, false);

    const invalid = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'WrongPass123!' });

    expect(invalid.status).toBe(401);
    expect(invalid.body.code).toBe('INVALID_CREDENTIALS');

    const unverified = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD });

    expect(unverified.status).toBe(403);
    expect(unverified.body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('requires an access token for /me', async () => {
    const missing = await request(app.getHttpServer()).get('/api/v1/me');
    const invalid = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', 'Bearer invalid');

    expect(missing.status).toBe(401);
    expect(invalid.status).toBe(401);
  });

  it('requires CSRF protection for refresh and reissues a CSRF cookie after browser restart', async () => {
    const email = uniqueEmail();
    await registerUser(email);
    const session = await login(email);

    const withoutCsrf = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refresh_token=${session.refreshToken}`]);

    expect(withoutCsrf.status).toBe(403);
    expect(withoutCsrf.body.code).toBe('CSRF_TOKEN_INVALID');
    expect(extractCookie(withoutCsrf, 'csrf_token').length).toBeGreaterThan(0);

    const setCookie = withoutCsrf.headers['set-cookie'];
    const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
    const csrfCookie = cookies.find(
      (value): value is string => typeof value === 'string' && value.startsWith('csrf_token='),
    );

    expect(csrfCookie).toContain('Max-Age=2592000');

    const retry = await refreshWith(session.refreshToken, extractCookie(withoutCsrf, 'csrf_token'));

    expect(retry.status).toBe(200);
    expect(retry.body.accessToken).toBeTypeOf('string');
  });

  it('clears the refresh cookie when the refresh token is invalid', async () => {
    const email = uniqueEmail();
    await registerUser(email);
    const session = await login(email);

    const invalid = await refreshWith(
      '11111111-1111-4111-8111-111111111111.invalid-secret',
      session.csrfToken,
    );

    expect(invalid.status).toBe(401);
    expect(invalid.body.code).toBe('INVALID_REFRESH_TOKEN');

    const setCookie = invalid.headers['set-cookie'];
    const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
    const refreshCookie = cookies.find(
      (value): value is string => typeof value === 'string' && value.startsWith('refresh_token='),
    );

    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain('refresh_token=;');
    expect(refreshCookie).toContain('Path=/api/v1/auth');
  });

  it('returns 401 and clears the cookie for a malformed refresh token', async () => {
    const email = uniqueEmail();
    await registerUser(email);
    const session = await login(email);

    const malformed = await refreshWith('not-a-uuid.invalid-secret', session.csrfToken);

    expect(malformed.status).toBe(401);
    expect(malformed.body.code).toBe('INVALID_REFRESH_TOKEN');

    const setCookie = malformed.headers['set-cookie'];
    const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
    const refreshCookie = cookies.find(
      (value): value is string => typeof value === 'string' && value.startsWith('refresh_token='),
    );

    expect(refreshCookie).toBeDefined();
    expect(refreshCookie).toContain('refresh_token=;');
    expect(refreshCookie).toContain('Path=/api/v1/auth');
  });

  it('rotates refresh token and revokes sessions on reuse', async () => {
    const email = uniqueEmail();
    await registerUser(email);
    const session = await login(email);

    const firstRefresh = await refreshWith(session.refreshToken, session.csrfToken);

    expect(firstRefresh.status).toBe(200);
    expect(firstRefresh.body.accessToken).toBeTypeOf('string');

    const rotatedRefreshToken = extractCookie(firstRefresh, 'refresh_token');

    expect(rotatedRefreshToken).not.toBe(session.refreshToken);

    const reuse = await refreshWith(session.refreshToken, session.csrfToken);

    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe('REFRESH_TOKEN_REUSED');

    const oldAccess = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(oldAccess.status).toBe(401);

    const rotatedAfterReuse = await refreshWith(rotatedRefreshToken, session.csrfToken);

    expect(rotatedAfterReuse.status).toBe(401);
    expect(rotatedAfterReuse.body.code).toBe('INVALID_REFRESH_TOKEN');
  });

  it('revokes the session on logout', async () => {
    const email = uniqueEmail();
    await registerUser(email);
    const session = await login(email);

    const logout = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .set('Cookie', [`refresh_token=${session.refreshToken}`, `csrf_token=${session.csrfToken}`])
      .set('x-csrf-token', session.csrfToken);

    expect(logout.status).toBe(204);

    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(me.status).toBe(401);

    const refresh = await refreshWith(session.refreshToken, session.csrfToken);
    expect(refresh.status).toBe(401);
  });

  it('keeps logout idempotent and clears the cookie without a valid access token', async () => {
    const email = uniqueEmail();
    await registerUser(email);
    const session = await login(email);

    const withoutAccess = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', [`refresh_token=${session.refreshToken}`, `csrf_token=${session.csrfToken}`])
      .set('x-csrf-token', session.csrfToken);

    expect(withoutAccess.status).toBe(204);
    expect(
      (Array.isArray(withoutAccess.headers['set-cookie'])
        ? withoutAccess.headers['set-cookie']
        : [withoutAccess.headers['set-cookie']]
      ).some(
        (cookie: unknown) =>
          typeof cookie === 'string' &&
          cookie.startsWith('refresh_token=;') &&
          cookie.includes('Path=/api/v1/auth'),
      ),
    ).toBe(true);

    const expiredAccess = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', 'Bearer expired-or-invalid-token')
      .set('Cookie', [`refresh_token=${session.refreshToken}`, `csrf_token=${session.csrfToken}`])
      .set('x-csrf-token', session.csrfToken);

    expect(expiredAccess.status).toBe(204);

    const anonymous = await request(app.getHttpServer()).post('/api/v1/auth/logout');
    expect(anonymous.status).toBe(204);
  });

  it('revokes all sessions with logout-all', async () => {
    const email = uniqueEmail();
    await registerUser(email);
    const first = await login(email);
    const second = await login(email);

    const logoutAll = await request(app.getHttpServer())
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .set('Cookie', [`refresh_token=${first.refreshToken}`, `csrf_token=${first.csrfToken}`])
      .set('x-csrf-token', first.csrfToken);

    expect(logoutAll.status).toBe(204);

    for (const session of [first, second]) {
      const me = await request(app.getHttpServer())
        .get('/api/v1/me')
        .set('Authorization', `Bearer ${session.accessToken}`);

      expect(me.status).toBe(401);

      const refresh = await refreshWith(session.refreshToken, session.csrfToken);
      expect(refresh.status).toBe(401);
    }
  });

  it('rejects access immediately after the user is blocked', async () => {
    const email = uniqueEmail();
    await registerUser(email);
    const session = await login(email);

    await db.update(users).set({ status: 'blocked' }).where(eq(users.id, session.userId));

    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${session.accessToken}`);

    expect(me.status).toBe(403);
    expect(me.body.code).toBe('ACCOUNT_BLOCKED');
  });
});
