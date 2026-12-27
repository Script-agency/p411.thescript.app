import { Body, Controller, Get, HttpCode, Post, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { IsNotEmpty, IsString } from 'class-validator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { Public } from '../src/auth/access.decorators';
import { configureApp } from '../src/app.setup';
import type { Env } from '../src/config/env.schema';

class ValidationTestDto {
  @IsString()
  @IsNotEmpty()
  name!: string;
}

@Controller('test-validation')
@Public()
class ValidationTestController {
  @Post()
  create(@Body() dto: ValidationTestDto): ValidationTestDto {
    return dto;
  }
}

@Controller('test-csrf')
@Public()
class CsrfTestController {
  @Post()
  @HttpCode(200)
  create(): { ok: true } {
    return { ok: true };
  }
}

@Controller('test-protected')
class ProtectedTestController {
  @Get()
  get(): { ok: true } {
    return { ok: true };
  }
}

function getCsrfCookie(response: { headers: Record<string, unknown> }): string {
  const setCookie = response.headers['set-cookie'];
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  const csrfCookie = cookies.find(
    (cookie): cookie is string => typeof cookie === 'string' && cookie.startsWith('csrf_token='),
  );

  if (!csrfCookie) {
    throw new Error('csrf_token cookie is missing');
  }

  return (csrfCookie.split(';')[0] ?? '').slice('csrf_token='.length);
}

describe('API foundation (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ValidationTestController, CsrfTestController, ProtectedTestController],
    }).compile();

    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useLogger(false);

    const config = app.get<ConfigService<Env, true>>(ConfigService);
    configureApp(app, config);

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns live status and propagates a valid request id', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('x-request-id', 'client-request-1234');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBe('client-request-1234');
    expect(response.body).toEqual({
      status: 'ok',
      service: 'api',
    });
  });

  it('generates a request id when the incoming header is invalid', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('x-request-id', 'bad');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  it('serves the OpenAPI JSON document', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/docs-json')
      .set('x-request-id', 'openapi-request-1234');

    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe('3.1.0');
    expect(response.body.info?.title).toBe('Authority API');
  });

  it('returns Problem Details for unknown routes', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/does-not-exist')
      .set('x-request-id', 'missing-route-1234');

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body).toMatchObject({
      type: 'https://authority.local/problems/not-found',
      title: 'Not Found',
      status: 404,
      code: 'NOT_FOUND',
      requestId: 'missing-route-1234',
    });
  });

  it('returns validation errors in Problem Details', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/test-validation')
      .set('x-request-id', 'validation-request-1234')
      .send({ extra: true });

    expect(response.status).toBe(400);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body).toMatchObject({
      type: 'https://authority.local/problems/validation-error',
      title: 'Bad Request',
      status: 400,
      detail: 'Request validation failed',
      code: 'VALIDATION_ERROR',
      requestId: 'validation-request-1234',
    });
    expect(response.body.errors).toEqual(expect.any(Array));
    expect(response.body.errors.length).toBeGreaterThan(0);
  });

  it('sets security headers and a strict script CSP', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live');

    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(response.headers['permissions-policy']).toContain('camera=()');
    expect(response.headers['strict-transport-security']).toContain('max-age=31536000');

    const csp = String(response.headers['content-security-policy']);

    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('allows only configured CORS origins', async () => {
    const allowed = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('Origin', 'http://localhost:5173');
    const denied = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .set('Origin', 'https://evil.example');

    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();

    // The browser must be able to read these headers cross-origin, including
    // the export filename from Content-Disposition.
    const exposedHeaders = String(allowed.headers['access-control-expose-headers']).split(',');
    const normalizedExposedHeaders = exposedHeaders.map((header) => header.trim().toLowerCase());

    expect(normalizedExposedHeaders).toEqual(
      expect.arrayContaining(['content-disposition', 'retry-after', 'x-request-id']),
    );

    const preflight = await request(app.getHttpServer())
      .options('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-captcha-token');

    expect(preflight.status).toBe(204);
    expect(String(preflight.headers['access-control-allow-headers']).toLowerCase()).toContain(
      'x-captcha-token',
    );
  });

  it('issues a readable CSRF cookie', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live');
    const setCookie = response.headers['set-cookie'];
    const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
    const csrfCookie = cookies.find(
      (cookie): cookie is string => typeof cookie === 'string' && cookie.startsWith('csrf_token='),
    );

    expect(csrfCookie).toBeDefined();
    expect(csrfCookie).not.toContain('HttpOnly');
    expect(csrfCookie).toContain('SameSite=Lax');
    expect(csrfCookie).toContain('Path=/');
    expect(csrfCookie).toContain('Max-Age=2592000');
  });

  it('rejects cookie-authenticated writes without a CSRF token', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live');
    const csrfToken = getCsrfCookie(response);
    const result = await request(app.getHttpServer())
      .post('/api/v1/test-csrf')
      .set('Cookie', [`refresh_token=test-refresh`, `csrf_token=${csrfToken}`])
      .send({});

    expect(result.status).toBe(403);
    expect(result.headers['content-type']).toContain('application/problem+json');
    expect(result.body.code).toBe('CSRF_TOKEN_INVALID');
  });

  it('accepts cookie-authenticated writes with a matching CSRF token', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live');
    const csrfToken = getCsrfCookie(response);
    const result = await request(app.getHttpServer())
      .post('/api/v1/test-csrf')
      .set('Cookie', [`refresh_token=test-refresh`, `csrf_token=${csrfToken}`])
      .set('x-csrf-token', csrfToken)
      .send({});

    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: true });
  });

  it('rejects cookie-authenticated writes with a mismatched CSRF token', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/health/live');
    const csrfToken = getCsrfCookie(response);
    const result = await request(app.getHttpServer())
      .post('/api/v1/test-csrf')
      .set('Cookie', [`refresh_token=test-refresh`, `csrf_token=${csrfToken}`])
      .set('x-csrf-token', 'wrong-token')
      .send({});

    expect(result.status).toBe(403);
    expect(result.body.code).toBe('CSRF_TOKEN_INVALID');
  });

  it('requires explicit public access for unannotated routes', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/test-protected');

    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHORIZED');
  });

  it('rejects request bodies larger than the configured limit', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/test-csrf')
      .set('Content-Type', 'application/json')
      .send({ data: 'x'.repeat(1_100_000) });

    expect(response.status).toBe(413);
    expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
