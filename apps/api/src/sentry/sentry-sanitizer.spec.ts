import type { ErrorEvent } from '@sentry/nestjs';
import { describe, expect, it } from 'vitest';

import { redactSensitiveData, sanitizeSentryEvent } from './sentry-sanitizer';

describe('Sentry sanitizer', () => {
  it('redacts sensitive fields recursively', () => {
    const data = redactSensitiveData({
      user: {
        email: 'user@example.com',
        password: 'secret-password',
      },
      nested: {
        apiKey: 'secret-api-key',
        safe: 'visible',
      },
    });

    expect(data).toEqual({
      user: {
        email: 'user@example.com',
        password: '[REDACTED]',
      },
      nested: {
        apiKey: '[REDACTED]',
        safe: 'visible',
      },
    });
  });

  it('handles circular structures', () => {
    const value: Record<string, unknown> = { name: 'safe' };
    value.self = value;

    expect(redactSensitiveData(value)).toEqual({
      name: 'safe',
      self: '[Circular]',
    });
  });

  it('sanitizes request headers, query string, body and extras', () => {
    const event = {
      request: {
        headers: {
          authorization: 'Bearer secret',
          'x-request-id': 'request-1234',
          cookie: 'session=secret',
          'content-type': 'application/json',
        },
        cookies: { session: 'secret' },
        query_string: 'token=secret&search=retry',
        data: {
          email: 'user@example.com',
          password: 'secret',
        },
      },
      extra: {
        accessToken: 'secret',
        safe: 'value',
      },
      breadcrumbs: [
        {
          message: 'request',
          data: {
            cookie: 'session=secret',
            route: '/entries',
          },
        },
      ],
    } as unknown as ErrorEvent;

    const sanitized = sanitizeSentryEvent(event);

    expect(sanitized.request?.headers).toMatchObject({
      authorization: '[REDACTED]',
      cookie: '[REDACTED]',
      'x-request-id': 'request-1234',
      'content-type': 'application/json',
    });
    expect(sanitized.request?.cookies).toBeUndefined();
    expect(sanitized.request?.query_string).toContain('token=%5BREDACTED%5D');
    expect(sanitized.request?.data).toMatchObject({
      email: 'user@example.com',
      password: '[REDACTED]',
    });
    expect(sanitized.extra).toMatchObject({
      accessToken: '[REDACTED]',
      safe: 'value',
    });
    expect(sanitized.breadcrumbs?.[0]?.data).toMatchObject({
      cookie: '[REDACTED]',
      route: '/entries',
    });
  });
});
