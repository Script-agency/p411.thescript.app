import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import {
  DEAD_LETTER_CLEANUP_INTERVAL_MS,
  DEAD_LETTER_QUEUE,
  DEAD_LETTER_RETENTION_SECONDS,
  type DeadLetterJobData,
} from '../queue/queue.constants';

@Injectable()
export class DeadLetterMaintenanceService implements OnModuleInit, OnModuleDestroy {
  private interval: ReturnType<typeof setInterval> | undefined;

  constructor(
    @InjectQueue(DEAD_LETTER_QUEUE)
    private readonly deadLetterQueue: Queue<DeadLetterJobData>,
    @InjectPinoLogger(DeadLetterMaintenanceService.name)
    private readonly logger: PinoLogger,
  ) {}

  onModuleInit(): void {
    void this.tick();
    this.interval = setInterval(() => {
      void this.tick();
    }, DEAD_LETTER_CLEANUP_INTERVAL_MS);
    this.interval.unref();
  }

  onModuleDestroy(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }
  }

  async cleanupExpired(now = Date.now()): Promise<number> {
    const cutoff = now - DEAD_LETTER_RETENTION_SECONDS * 1000;
    const jobs = await this.deadLetterQueue.getJobs(['waiting', 'delayed']);
    let removed = 0;

    for (const job of jobs) {
      if (job.timestamp >= cutoff) {
        continue;
      }

      try {
        await job.remove();
        removed += 1;
      } catch (error) {
        this.logger.warn(
          {
            jobId: job.id,
            err: error instanceof Error ? error.message : String(error),
          },
          'Failed to remove expired dead-letter job',
        );
      }
    }

    if (removed > 0) {
      this.logger.info(
        {
          queue: DEAD_LETTER_QUEUE,
          removed,
          remaining: jobs.length - removed,
        },
        'Expired dead-letter jobs cleaned up',
      );
    }

    return removed;
  }

  private async tick(): Promise<void> {
    try {
      await this.cleanupExpired();
    } catch (error) {
      this.logger.warn(
        {
          err: error instanceof Error ? error.message : String(error),
        },
        'Dead-letter queue maintenance failed',
      );
    }
  }
}
