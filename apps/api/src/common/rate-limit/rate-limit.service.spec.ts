import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';

import { RateLimitService } from './rate-limit.service';

function redisStub(overrides: Partial<Redis> = {}): Redis & {
  connect: ReturnType<typeof vi.fn>;
  eval: ReturnType<typeof vi.fn>;
} {
  return {
    status: 'ready',
    connect: vi.fn(),
    eval: vi.fn(),
    ...overrides,
  } as unknown as Redis & {
    connect: ReturnType<typeof vi.fn>;
    eval: ReturnType<typeof vi.fn>;
  };
}

describe('RateLimitService', () => {
  it('reconnects a lazily created Redis client on startup', async () => {
    const redis = redisStub({ status: 'end' });
    redis.connect.mockImplementation(async () => {
      redis.status = 'ready';
    });
    redis.eval.mockResolvedValue([1, 60]);

    const service = new RateLimitService(redis);
    await service.onModuleInit();

    expect(redis.connect).toHaveBeenCalledTimes(1);

    await expect(service.consume('global:127.0.0.1', 300, 60)).resolves.toEqual({
      allowed: true,
      remaining: 299,
      retryAfterSeconds: 60,
    });
  });

  it('does not fail startup when Redis is temporarily unavailable', async () => {
    const redis = redisStub({ status: 'wait' });
    redis.connect.mockRejectedValue(new Error('connection refused'));

    const service = new RateLimitService(redis);

    await expect(service.onModuleInit()).resolves.toBeUndefined();
  });

  it('falls back to an in-memory fixed window and resumes Redis after recovery', async () => {
    const redis = redisStub();
    redis.eval.mockRejectedValueOnce(new Error('Redis connection is closed'));
    redis.eval.mockRejectedValueOnce(new Error('Redis connection is closed'));
    redis.eval.mockResolvedValueOnce([2, 30]);

    const service = new RateLimitService(redis);

    const first = await service.consume('global:127.0.0.1', 1, 60);
    const second = await service.consume('global:127.0.0.1', 1, 60);

    expect(first).toMatchObject({ allowed: true, remaining: 0 });
    expect(second).toMatchObject({ allowed: false, remaining: 0 });
    expect(second.retryAfterSeconds).toBeGreaterThan(0);

    const recovered = await service.consume('global:127.0.0.1', 10, 60);

    expect(recovered).toEqual({
      allowed: true,
      remaining: 8,
      retryAfterSeconds: 30,
    });
    expect(redis.eval).toHaveBeenCalledTimes(3);
  });
});
