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

class FakeRedis {
  status: Redis['status'] = 'ready';
  readonly store = new Map<string, { value: string; expiresAt: number | null }>();
  fail = false;
  connectCalls = 0;

  async connect(): Promise<void> {
    this.connectCalls += 1;
    this.status = 'ready';
  }

  async incr(key: string): Promise<number> {
    this.guard();
    const current = this.read(key);
    const next = Number(current?.value ?? 0) + 1;
    this.store.set(key, { value: String(next), expiresAt: current?.expiresAt ?? null });
    return next;
  }

  async expire(key: string, seconds: number): Promise<number> {
    this.guard();
    const entry = this.read(key);

    if (!entry) {
      return 0;
    }

    entry.expiresAt = Date.now() + seconds * 1000;
    return 1;
  }

  async ttl(key: string): Promise<number> {
    this.guard();
    const entry = this.read(key);

    if (!entry) {
      return -2;
    }

    if (entry.expiresAt === null) {
      return -1;
    }

    return Math.max(0, Math.ceil((entry.expiresAt - Date.now()) / 1000));
  }

  async get(key: string): Promise<string | null> {
    this.guard();
    return this.read(key)?.value ?? null;
  }

  async set(key: string, value: string, ...options: Array<string | number>): Promise<'OK' | null> {
    this.guard();
    let seconds: number | undefined;
    let onlyIfMissing = false;

    for (let index = 0; index < options.length; index += 1) {
      const option = String(options[index]).toUpperCase();

      if (option === 'EX') {
        seconds = Number(options[index + 1]);
        index += 1;
      } else if (option === 'NX') {
        onlyIfMissing = true;
      }
    }

    if (onlyIfMissing && this.read(key)) {
      return null;
    }

    this.store.set(key, {
      value,
      expiresAt: seconds === undefined ? null : Date.now() + seconds * 1000,
    });
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    this.guard();
    let deleted = 0;

    for (const key of keys) {
      this.read(key);

      if (this.store.delete(key)) {
        deleted += 1;
      }
    }

    return deleted;
  }

  private read(key: string): { value: string; expiresAt: number | null } | undefined {
    const entry = this.store.get(key);

    if (
      entry?.expiresAt !== null &&
      entry?.expiresAt !== undefined &&
      entry.expiresAt <= Date.now()
    ) {
      this.store.delete(key);
      return undefined;
    }

    return entry;
  }

  private guard(): void {
    if (this.fail) {
      throw new Error('Redis connection is closed');
    }
  }
}

function createService(
  options: {
    captchaEnabled?: boolean;
    redis?: FakeRedis;
    config?: Record<string, number>;
  } = {},
) {
  const redis = options.redis ?? new FakeRedis();
  const values = { ...CONFIG_VALUES, ...options.config };
  const config = {
    get: (key: string) => values[key],
  } as unknown as ConfigService<Env, true>;
  const captcha = {
    isEnabled: () => options.captchaEnabled ?? false,
    verify: vi.fn().mockResolvedValue(true),
  };
  const logger = {
    warn: vi.fn(),
  };
  const service = new LoginAttemptService(
    redis as unknown as Redis,
    config,
    captcha as unknown as CaptchaService,
    logger as never,
  );

  return { service, redis, captcha, logger };
}

describe('LoginAttemptService', () => {
  it('reconnects Redis before checking a block', async () => {
    const redis = new FakeRedis();
    redis.status = 'end';
    const { service } = createService({ redis });

    await expect(
      service.assertNotBlocked('email-hash', '127.0.0.1', null),
    ).resolves.toBeUndefined();

    expect(redis.connectCalls).toBe(1);
  });

  it('scopes a hard lock to the email and IP pair instead of the whole account', async () => {
    const { service, redis } = createService();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await service.recordFailure('email-hash', '198.51.100.10');
    }

    await expect(
      service.assertNotBlocked('email-hash', '198.51.100.10', null),
    ).rejects.toMatchObject({
      status: 429,
      response: expect.objectContaining({ code: 'LOGIN_BLOCKED' }),
    });
    await expect(
      service.assertNotBlocked('email-hash', '203.0.113.20', null),
    ).resolves.toBeUndefined();
    expect(await redis.get('login:fail:email:email-hash')).toBe('3');
  });

  it('requires captcha after distributed failures without globally blocking the account', async () => {
    const { service, captcha } = createService({ captchaEnabled: true });

    for (const ip of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) {
      await service.recordFailure('email-hash', ip);
    }

    await expect(
      service.assertNotBlocked('email-hash', '203.0.113.99', null),
    ).rejects.toMatchObject({
      status: 429,
      response: expect.objectContaining({ code: 'CAPTCHA_REQUIRED' }),
    });

    await expect(
      service.assertNotBlocked('email-hash', '203.0.113.99', 'captcha-token'),
    ).resolves.toBeUndefined();
    expect(captcha.verify).toHaveBeenCalledWith('captcha-token', '203.0.113.99');
  });

  it('does not extend an active block when another failure is recorded concurrently', async () => {
    const { service, redis } = createService({
      config: { AUTH_LOGIN_MAX_FAILURES: 1 },
    });

    await service.recordFailure('email-hash', '198.51.100.10');
    const blockKey = [...redis.store.keys()].find((key) => key.startsWith('login:block:pair:'));
    expect(blockKey).toBeDefined();
    const originalExpiry = redis.store.get(blockKey!)?.expiresAt;

    await service.recordFailure('email-hash', '198.51.100.10');

    expect(redis.store.get(blockKey!)?.expiresAt).toBe(originalExpiry);
  });

  it('keeps enforcing pair blocks in memory while Redis is unavailable and resets them', async () => {
    const { service, redis } = createService();
    redis.fail = true;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await service.recordFailure('email-hash', '198.51.100.10');
    }

    await expect(
      service.assertNotBlocked('email-hash', '198.51.100.10', null),
    ).rejects.toMatchObject({
      status: 429,
      response: expect.objectContaining({ code: 'LOGIN_BLOCKED' }),
    });

    await service.reset('email-hash', '198.51.100.10');

    await expect(
      service.assertNotBlocked('email-hash', '198.51.100.10', null),
    ).resolves.toBeUndefined();
  });

  it('uses Redis again after the connection recovers', async () => {
    const { service, redis } = createService();
    redis.fail = true;
    await service.recordFailure('email-hash', '198.51.100.10');

    redis.fail = false;
    await service.recordFailure('email-hash', '198.51.100.10');

    const pairKey = [...redis.store.keys()].find((key) =>
      key.startsWith('login:fail:pair:email-hash:'),
    );
    expect(pairKey).toBeDefined();
    expect(await redis.get(pairKey!)).toBe('1');
    expect(await redis.get('login:fail:email:email-hash')).toBe('1');
  });
});
