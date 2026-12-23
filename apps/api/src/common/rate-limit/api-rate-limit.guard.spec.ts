import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';

import type { Env } from '../../config/env.schema';
import { ApiRateLimitGuard } from './api-rate-limit.guard';
import { RateLimitExceededException } from './rate-limit.exception';
import type { RateLimitService } from './rate-limit.service';

function contextFor(method: string, path: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        method,
        path,
        ip: '127.0.0.1',
      }),
    }),
  } as unknown as ExecutionContext;
}

function guardWith(consume: ReturnType<typeof vi.fn>): ApiRateLimitGuard {
  const config = {
    get: () => 300,
  } as unknown as ConfigService<Env, true>;

  return new ApiRateLimitGuard(config, {
    consume,
  } as unknown as RateLimitService);
}

describe('ApiRateLimitGuard', () => {
  it('throws a 429 exception with Retry-After information', async () => {
    const consume = vi.fn().mockResolvedValue({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 42,
    });
    const guard = guardWith(consume);

    await expect(guard.canActivate(contextFor('POST', '/api/v1/auth/login'))).rejects.toMatchObject(
      {
        retryAfterSeconds: 42,
      },
    );
    await expect(
      guard.canActivate(contextFor('POST', '/api/v1/auth/login')),
    ).rejects.toBeInstanceOf(RateLimitExceededException);
    expect(consume).toHaveBeenCalledWith('global:127.0.0.1', 300, 60);
  });

  it('skips health and docs routes', async () => {
    const consume = vi.fn();
    const guard = guardWith(consume);

    await expect(guard.canActivate(contextFor('GET', '/api/v1/health/live'))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor('GET', '/api/docs'))).resolves.toBe(true);
    await expect(guard.canActivate(contextFor('OPTIONS', '/api/v1/auth/login'))).resolves.toBe(
      true,
    );
    expect(consume).not.toHaveBeenCalled();
  });
});
