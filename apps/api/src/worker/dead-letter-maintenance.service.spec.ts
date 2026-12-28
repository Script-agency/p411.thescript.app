import type { Queue } from 'bullmq';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';

import {
  DEAD_LETTER_JOB_OPTIONS,
  DEAD_LETTER_RETENTION_SECONDS,
  DEFAULT_MAIL_JOB_OPTIONS,
  DEFAULT_SYSTEM_JOB_OPTIONS,
  FAILED_JOB_RETENTION_SECONDS,
} from '../queue/queue.constants';
import { DeadLetterMaintenanceService } from './dead-letter-maintenance.service';

function job(id: string, timestamp: number) {
  return { id, timestamp, remove: vi.fn(async () => undefined) };
}

describe('DeadLetterMaintenanceService', () => {
  it('removes only dead-letter jobs older than the retention window', async () => {
    const now = 2_000_000_000_000;
    const oldJob = job('old', now - (DEAD_LETTER_RETENTION_SECONDS + 60) * 1000);
    const freshJob = job('fresh', now - 60 * 1000);
    const queue = {
      getJobs: vi.fn(async () => [oldJob, freshJob]),
    } as unknown as Queue;
    const logger = { info: vi.fn(), warn: vi.fn() };
    const service = new DeadLetterMaintenanceService(queue, logger as unknown as PinoLogger);

    await expect(service.cleanupExpired(now)).resolves.toBe(1);
    expect(oldJob.remove).toHaveBeenCalledTimes(1);
    expect(freshJob.remove).not.toHaveBeenCalled();
  });

  it('configures bounded retention for failed and dead-letter jobs', () => {
    expect(DEFAULT_SYSTEM_JOB_OPTIONS.removeOnFail).toMatchObject({
      age: FAILED_JOB_RETENTION_SECONDS,
      count: 1000,
    });
    expect(DEFAULT_MAIL_JOB_OPTIONS.removeOnFail).toMatchObject({
      age: FAILED_JOB_RETENTION_SECONDS,
      count: 1000,
    });
    expect(DEAD_LETTER_JOB_OPTIONS.removeOnComplete).toMatchObject({
      age: DEAD_LETTER_RETENTION_SECONDS,
      count: 5000,
    });
  });
});
