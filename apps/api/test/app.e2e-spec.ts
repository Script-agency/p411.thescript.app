import { Body, Controller, Post, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { IsNotEmpty, IsString } from 'class-validator';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { Env } from '../src/config/env.schema';

class ValidationTestDto {
  @IsString()
  @IsNotEmpty()
  name!: string;
}

@Controller('test-validation')
class ValidationTestController {
  @Post()
  create(@Body() dto: ValidationTestDto): ValidationTestDto {
    return dto;
  }
}

describe('API foundation (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ValidationTestController],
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
});
