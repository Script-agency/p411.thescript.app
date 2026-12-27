import type { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';

import type { CaptchaService } from '../common/captcha/captcha.service';
import type { Env } from '../config/env.schema';
import { LoginAttemptService } from './login-attempt.service';

const CONFIG_VALUES: Record<string, number> = {
  AUTH_LOGIN_MAX_FAILURES: 3,
  AUTH_LOGIN_FAILURE_WINDOW_SECONDS: 900,
  AUTH_LOGIN_BASE_BLOCK_SECONDS: 60,
  AUTH_LOGIN_MAX_BLOCK_SECONDS: 3600,
};

type RedisStub = {
  status: Redis['status'];
  connect: ReturnType<typeof vi.fn>;
  ttl: ReturnType<typeof vi.fn>;
  incr: ReturnType<typeof vi.fn>;
  expire: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  del: ReturnType<typeof vi.fn>;
};

function createService(overrides: Partial<RedisStub> = {}) {
  const redis: RedisStub = {
    status: 'ready',
    connect: vi.fn(),
    ttl: vi.fn().mockResolvedValue(-2),
    incr: vi.fn(),
    expire: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    ...overrides,
  };
  const config = {
    get: (key: string) => CONFIG_VALUES[key],
  } as unknown as ConfigService<Env, true>;
  const captcha = {
    isEnabled: () => false,
    verify: vi.fn(),
  } as unknown as CaptchaService;
  const logger = {
    warn: vi.fn(),
  };
  const service = new LoginAttemptService(
    redis as unknown as Redis,
    config,
    captcha,
    logger as never,
  );

  return { service, redis, logger };
}

describe('LoginAttemptService resilience', () => {
  it('reconnects Redis before checking a block', async () => {
    const { service, redis } = createService({ status: 'end' });
    redis.connect.mockImplementation(async () => {
      redis.status = 'ready';
    });

    await expect(
      service.assertNotBlocked('email-hash', '127.0.0.1', null),
    ).resolves.toBeUndefined();

    expect(redis.connect).toHaveBeenCalledTimes(1);
    expect(redis.ttl).toHaveBeenCalledWith('login:block:email-hash');
  });

  it('keeps enforcing login blocks in memory while Redis is unavailable', async () => {
    const { service, redis } = createService({
      ttl: vi.fn().mockRejectedValue(new Error('Redis connection is closed')),
      incr: vi.fn().mockRejectedValue(new Error('Redis connection is closed')),
      expire: vi.fn().mockRejectedValue(new Error('Redis connection is closed')),
      set: vi.fn().mockRejectedValue(new Error('Redis connection is closed')),
      del: vi.fn().mockRejectedValue(new Error('Redis connection is closed')),
    });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await service.recordFailure('email-hash');
    }

    await expect(service.assertNotBlocked('email-hash', '127.0.0.1', null)).rejects.toMatchObject({
      retryAfterSeconds: expect.any(Number),
    });
    await expect(service.assertNotBlocked('email-hash', '127.0.0.1', null)).rejects.toMatchObject({
      status: 429,
      response: expect.objectContaining({ code: 'LOGIN_BLOCKED' }),
    });

    await service.reset('email-hash');

    await expect(
      service.assertNotBlocked('email-hash', '127.0.0.1', null),
    ).resolves.toBeUndefined();
    expect(redis.incr).toHaveBeenCalledTimes(3);
  });

  it('uses Redis again after the connection recovers', async () => {
    const incr = vi
      .fn()
      .mockRejectedValueOnce(new Error('Redis connection is closed'))
      .mockResolvedValueOnce(1);
    const { service, redis } = createService({
      incr,
      expire: vi.fn().mockResolvedValueOnce(1),
    });

    await service.recordFailure('email-hash');
    await service.recordFailure('email-hash');

    expect(redis.incr).toHaveBeenCalledTimes(2);
    expect(redis.incr).toHaveBeenLastCalledWith('login:fail:email-hash');
    expect(redis.expire).toHaveBeenCalledWith('login:fail:email-hash', 900);
  });
});
