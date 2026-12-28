import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { DEAD_LETTER_QUEUE, MAIL_QUEUE, SYSTEM_QUEUE } from '../queue/queue.constants';

type QueueJobCounts = Awaited<ReturnType<Queue['getJobCounts']>>;

export interface QueueMetricsSnapshot {
  timestamp: string;
  queue: string;
  counts: QueueJobCounts;
  mailQueue: string;
  mailCounts: QueueJobCounts;
  mailOldestWaitingAgeMs: number | null;
  deadLetterQueue: string;
  deadLetterCounts: QueueJobCounts;
  deadLetterOldestAgeMs: number | null;
  oldestWaitingAgeMs: number | null;
}

const METRICS_INTERVAL_MS = 60_000;

@Injectable()
export class QueueMetricsService implements OnModuleInit, OnModuleDestroy {
  private interval: ReturnType<typeof setInterval> | undefined;

  constructor(
    @InjectQueue(SYSTEM_QUEUE) private readonly systemQueue: Queue,
    @InjectQueue(DEAD_LETTER_QUEUE) private readonly deadLetterQueue: Queue,
    @InjectQueue(MAIL_QUEUE) private readonly mailQueue: Queue,
    @InjectPinoLogger(QueueMetricsService.name)
    private readonly logger: PinoLogger,
  ) {}

  onModuleInit(): void {
    this.interval = setInterval(() => {
      void this.logSnapshot();
    }, METRICS_INTERVAL_MS);
    this.interval.unref();
  }

  onModuleDestroy(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }
  }

  async getSnapshot(): Promise<QueueMetricsSnapshot> {
    const [counts, mailCounts, deadLetterCounts, waiting, mailWaiting, deadLetterWaiting] =
      await Promise.all([
        this.systemQueue.getJobCounts(),
        this.mailQueue.getJobCounts(),
        this.deadLetterQueue.getJobCounts(),
        this.systemQueue.getWaiting(0, 0),
        this.mailQueue.getWaiting(0, 0),
        this.deadLetterQueue.getWaiting(0, 0),
      ]);

    const oldestWaiting = waiting[0];
    const oldestWaitingAgeMs = oldestWaiting
      ? Math.max(0, Date.now() - oldestWaiting.timestamp)
      : null;
    const oldestMailWaiting = mailWaiting[0];
    const mailOldestWaitingAgeMs = oldestMailWaiting
      ? Math.max(0, Date.now() - oldestMailWaiting.timestamp)
      : null;
    const oldestDeadLetter = deadLetterWaiting[0];
    const deadLetterOldestAgeMs = oldestDeadLetter
      ? Math.max(0, Date.now() - oldestDeadLetter.timestamp)
      : null;

    return {
      timestamp: new Date().toISOString(),
      queue: SYSTEM_QUEUE,
      counts,
      mailQueue: MAIL_QUEUE,
      mailCounts,
      mailOldestWaitingAgeMs,
      deadLetterQueue: DEAD_LETTER_QUEUE,
      deadLetterCounts,
      deadLetterOldestAgeMs,
      oldestWaitingAgeMs,
    };
  }

  private async logSnapshot(): Promise<void> {
    try {
      this.logger.info(await this.getSnapshot(), 'Queue metrics snapshot');
    } catch (error) {
      this.logger.warn(
        {
          err: error instanceof Error ? error.message : String(error),
        },
        'Failed to collect queue metrics',
      );
    }
  }
}
