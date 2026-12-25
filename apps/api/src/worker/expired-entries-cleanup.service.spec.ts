import type { ConfigService } from '@nestjs/config';
import type { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.schema';
import type { EntryPurgeService } from '../entries/entry-purge.service';
import { ExpiredEntriesCleanupService } from './expired-entries-cleanup.service';

type Harness = {
  service: ExpiredEntriesCleanupService;
  purgeExpired: ReturnType<typeof vi.fn>;
  logger: { info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
};

function createHarness(interval: number): Harness {
  const purgeExpired = vi.fn(async () => 0);
  const logger = { info: vi.fn(), error: vi.fn() };
  const config = { get: vi.fn(() => interval) } as unknown as ConfigService<Env, true>;
  const service = new ExpiredEntriesCleanupService(logger as unknown as PinoLogger, config, {
    purgeExpired,
  } as unknown as EntryPurgeService);

  return { service, purgeExpired, logger };
}

describe('ExpiredEntriesCleanupService', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('purges with the default batch size', async () => {
    const harness = createHarness(60_000);
    harness.purgeExpired.mockResolvedValueOnce(3);

    expect(await harness.service.runCleanup()).toBe(3);
    expect(harness.purgeExpired).toHaveBeenCalledWith(100);
    expect(harness.logger.info).not.toHaveBeenCalled();
  });

  it('is disabled when ENTRY_PURGE_POLL_INTERVAL_MS is 0', async () => {
    vi.useFakeTimers();
    const harness = createHarness(0);

    harness.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(120_000);

    expect(harness.purgeExpired).not.toHaveBeenCalled();
    harness.service.onModuleDestroy();
  });

  it('runs cleanup on the configured polling interval and stops on destroy', async () => {
    vi.useFakeTimers();
    const harness = createHarness(1_000);

    harness.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(harness.purgeExpired).toHaveBeenCalledTimes(1);
    expect(harness.purgeExpired).toHaveBeenCalledWith(100);

    harness.service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(harness.purgeExpired).toHaveBeenCalledTimes(1);
  });

  it('logs polling errors without leaking them', async () => {
    vi.useFakeTimers();
    const harness = createHarness(1_000);
    harness.purgeExpired.mockRejectedValueOnce(new Error('database unavailable'));

    harness.service.onModuleInit();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(harness.logger.error).toHaveBeenCalledTimes(1);
    expect(harness.logger.error.mock.calls[0]?.[1]).toBe('Expired entries cleanup failed');
    harness.service.onModuleDestroy();
  });
});
