import type { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { Env } from '../config/env.schema';
import type { Database } from '../auth/auth.types';
import { SettingsService } from './settings.service';

function configStub(): ConfigService<Env, true> {
  return {
    get: (key: string) => {
      if (key === 'DATABASE_URL') {
        return 'postgresql://authority:test@localhost:5432/authority';
      }

      if (key === 'ENTRY_RESTORE_WINDOW_DAYS') {
        return 30;
      }

      return undefined;
    },
  } as unknown as ConfigService<Env, true>;
}

function databaseStub(): Database {
  return {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [],
        }),
      }),
    }),
  } as unknown as Database;
}

type RedisStub = {
  status: Redis['status'];
  connect: ReturnType<typeof vi.fn>;
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  del: ReturnType<typeof vi.fn>;
};

function createService(overrides: Partial<RedisStub> = {}) {
  const redis: RedisStub = {
    status: 'ready',
    connect: vi.fn(),
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
    ...overrides,
  };

  return {
    service: new SettingsService(
      databaseStub(),
      redis as unknown as Redis,
      configStub(),
      {} as AuditService,
    ),
    redis,
  };
}

describe('SettingsService Redis resilience', () => {
  it('reconnects Redis before using the settings cache', async () => {
    const { service, redis } = createService({ status: 'end' });
    redis.connect.mockImplementation(async () => {
      redis.status = 'ready';
    });

    const settings = await service.getSettings();

    expect(settings.limits.restoreWindowDays).toBe(30);
    expect(redis.connect).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledTimes(1);
  });

  it('falls back to the database when Redis fails during cache access', async () => {
    const { service, redis } = createService({
      get: vi.fn().mockRejectedValue(new Error('Redis connection is closed')),
      set: vi.fn().mockRejectedValue(new Error('Redis connection is closed')),
    });

    await expect(service.getSettings()).resolves.toMatchObject({
      limits: { restoreWindowDays: 30 },
    });

    expect(redis.get).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledTimes(1);
  });
});
