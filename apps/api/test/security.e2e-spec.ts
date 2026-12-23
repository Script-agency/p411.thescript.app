import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { Env } from '../src/config/env.schema';

describe('Security input handling (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useLogger(false);

    const config = app.get<ConfigService<Env, true>>(ConfigService);
    configureApp(app, config);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('rejects SQL injection syntax in filter and sort parameters', async () => {
    const attempts = [
      '/api/v1/entries?sort=createdAt:desc;DROP%20TABLE%20entries;--',
      '/api/v1/entries?categoryId=%27%20OR%20%271%27%3D%271',
      '/api/v1/entries?authorId=%27%20OR%20%271%27%3D%271',
      '/api/v1/entries?limit=1%3BDROP%20TABLE%20entries',
      '/api/v1/search?sort=createdAt:desc;DROP%20TABLE%20entries;--',
      '/api/v1/search?categoryId=%27%20OR%20%271%27%3D%271',
      '/api/v1/search?dateFrom=not-a-date',
      '/api/v1/search/suggest?limit=10%3BDROP%20TABLE%20entries',
    ];

    for (const path of attempts) {
      const response = await request(app.getHttpServer()).get(path);

      expect(response.status, path).toBe(400);
      expect(response.body.code, path).toBe('VALIDATION_ERROR');
    }

    const categories = await request(app.getHttpServer()).get('/api/v1/categories');
    expect(categories.status).toBe(200);
  });

  it('treats SQL injection payloads as literal text values', async () => {
    const q = await request(app.getHttpServer()).get('/api/v1/entries').query({ q: "' OR 1=1 --" });
    expect(q.status).toBe(200);
    expect(Array.isArray(q.body.items)).toBe(true);

    const tag = await request(app.getHttpServer())
      .get('/api/v1/entries')
      .query({ tag: "' OR 1=1 --" });
    expect(tag.status).toBe(200);
    expect(Array.isArray(tag.body.items)).toBe(true);
  });
});
