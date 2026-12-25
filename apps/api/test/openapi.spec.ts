import SwaggerParser from '@apidevtools/swagger-parser';
import { describe, expect, it } from 'vitest';

import { loadOpenApiDocument } from '../src/openapi/openapi';

describe('OpenAPI contract', () => {
  it('is a valid OpenAPI 3.1 document', async () => {
    const document = loadOpenApiDocument();

    await expect(SwaggerParser.validate(structuredClone(document) as never)).resolves.toBeDefined();
    expect(document.openapi).toBe('3.1.0');
  });

  it('describes implemented and planned stage 1 modules', () => {
    const document = loadOpenApiDocument();
    const pathNames = Object.keys(document.paths);

    expect(pathNames).toEqual(
      expect.arrayContaining([
        '/api/v1/health/live',
        '/api/v1/health/ready',
        '/api/v1/auth/register',
        '/api/v1/auth/email/verify',
        '/api/v1/auth/email/resend',
        '/api/v1/auth/login',
        '/api/v1/auth/refresh',
        '/api/v1/auth/logout',
        '/api/v1/auth/logout-all',
        '/api/v1/auth/password/forgot',
        '/api/v1/auth/password/reset',
        '/api/v1/auth/password/change',
        '/api/v1/me',
        '/api/v1/me/avatar',
        '/api/v1/me/entries',
        '/api/v1/avatars/{userId}',
        '/api/v1/entries',
        '/api/v1/entries/{id}',
        '/api/v1/entries/{id}/export/markdown',
        '/api/v1/entries/{id}/publish',
        '/api/v1/entries/{id}/unpublish',
        '/api/v1/entries/{id}/hide',
        '/api/v1/entries/{id}/unhide',
        '/api/v1/entries/{id}/restore',
        '/api/v1/categories',
        '/api/v1/tags',
        '/api/v1/tags/autocomplete',
        '/api/v1/admin/categories',
        '/api/v1/admin/categories/{id}',
        '/api/v1/admin/tags',
        '/api/v1/admin/tags/merge',
        '/api/v1/admin/tags/{id}',
        '/api/v1/search',
        '/api/v1/entries/{id}/comments',
        '/api/v1/admin/users',
      ]),
    );

    expect(document.paths['/api/v1/health/live']?.get?.description).toBeDefined();

    for (const path of [
      '/api/v1/auth/register',
      '/api/v1/auth/email/verify',
      '/api/v1/auth/email/resend',
      '/api/v1/auth/login',
      '/api/v1/auth/refresh',
      '/api/v1/auth/logout',
      '/api/v1/auth/logout-all',
      '/api/v1/auth/password/forgot',
      '/api/v1/auth/password/reset',
      '/api/v1/auth/password/change',
      '/api/v1/me/avatar',
    ]) {
      expect(
        (document.paths[path]?.post as Record<string, unknown> | undefined)?.[
          'x-authority-implementation-status'
        ],
      ).toBe('implemented');
    }

    expect(
      (document.paths['/api/v1/me']?.get as Record<string, unknown> | undefined)?.[
        'x-authority-implementation-status'
      ],
    ).toBe('implemented');
    expect(
      (document.paths['/api/v1/me']?.patch as Record<string, unknown> | undefined)?.[
        'x-authority-implementation-status'
      ],
    ).toBe('implemented');
    expect(
      (document.paths['/api/v1/avatars/{userId}']?.get as Record<string, unknown> | undefined)?.[
        'x-authority-implementation-status'
      ],
    ).toBe('implemented');

    for (const [path, method] of [
      ['/api/v1/categories', 'get'],
      ['/api/v1/tags', 'get'],
      ['/api/v1/tags/autocomplete', 'get'],
      ['/api/v1/admin/categories', 'post'],
      ['/api/v1/admin/categories/{id}', 'patch'],
      ['/api/v1/admin/categories/{id}', 'delete'],
      ['/api/v1/admin/tags', 'get'],
      ['/api/v1/admin/tags/merge', 'post'],
      ['/api/v1/admin/tags/{id}', 'patch'],
      ['/api/v1/admin/tags/{id}', 'delete'],
      ['/api/v1/me/entries', 'get'],
      ['/api/v1/entries', 'get'],
      ['/api/v1/entries', 'post'],
      ['/api/v1/entries/{id}', 'get'],
      ['/api/v1/entries/{id}', 'patch'],
      ['/api/v1/entries/{id}', 'delete'],
      ['/api/v1/entries/{id}/export/markdown', 'get'],
      ['/api/v1/entries/{id}/publish', 'post'],
      ['/api/v1/entries/{id}/unpublish', 'post'],
      ['/api/v1/entries/{id}/hide', 'post'],
      ['/api/v1/entries/{id}/unhide', 'post'],
      ['/api/v1/entries/{id}/restore', 'post'],
    ] as const) {
      expect(
        (document.paths[path]?.[method] as Record<string, unknown> | undefined)?.[
          'x-authority-implementation-status'
        ],
      ).toBe('implemented');
    }
  });

  it('includes security, errors, pagination, idempotency and SSE contracts', () => {
    const document = loadOpenApiDocument();

    expect(document.components?.securitySchemes).toMatchObject({
      bearerAuth: expect.objectContaining({ type: 'http', scheme: 'bearer' }),
      refreshCookie: expect.objectContaining({ type: 'apiKey', in: 'cookie' }),
    });
    expect(document.components?.schemas).toMatchObject({
      ProblemDetails: expect.any(Object),
      PaginationMeta: expect.any(Object),
      SseEvent: expect.any(Object),
    });
    expect(document.components?.responses).toMatchObject({
      BadRequest: expect.any(Object),
      Unauthorized: expect.any(Object),
      TooManyRequests: expect.any(Object),
      SseStream: expect.any(Object),
    });

    expect(JSON.stringify(document.paths['/api/v1/entries']?.post)).toContain(
      '#/components/parameters/IdempotencyKey',
    );
    expect(JSON.stringify(document.paths['/api/v1/entries/{id}/attachments']?.post)).toContain(
      '#/components/parameters/IdempotencyKey',
    );
    expect(JSON.stringify(document.paths['/api/v1/attachments/{id}/content']?.get)).toContain(
      '"viewer"',
    );
    const markdownExport = document.paths['/api/v1/entries/{id}/export/markdown']?.get;
    expect(JSON.stringify(markdownExport)).toContain('text/markdown; charset=utf-8');
    expect(JSON.stringify(markdownExport)).toContain('Content-Disposition');
    expect(
      (markdownExport as Record<string, unknown> | undefined)?.[
        'x-authority-implementation-status'
      ],
    ).toBe('implemented');
  });
});
