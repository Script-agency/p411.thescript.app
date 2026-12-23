import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import {
  DEAD_LETTER_QUEUE,
  createDeadLetterJobId,
  type DeadLetterJobData,
} from '../queue/queue.constants';

@Injectable()
export class DeadLetterService {
  constructor(
    @InjectQueue(DEAD_LETTER_QUEUE)
    private readonly deadLetterQueue: Queue<DeadLetterJobData>,
    @InjectPinoLogger(DeadLetterService.name)
    private readonly logger: PinoLogger,
  ) {}

  async handleFailure(job: Job, error: Error): Promise<boolean> {
    const attempts = job.opts.attempts ?? 1;

    if (job.attemptsMade < attempts) {
      return false;
    }

    const originalJobId = String(job.id ?? 'unknown');
    const failedAt = new Date().toISOString();

    try {
      await this.deadLetterQueue.add(
        'dead-letter',
        {
          originalQueue: job.queueName,
          originalJobId,
          originalJobName: job.name,
          data: job.data,
          failedReason: error.message,
          attemptsMade: job.attemptsMade,
          failedAt,
        },
        {
          jobId: createDeadLetterJobId(originalJobId),
        },
      );

      this.logger.warn(
        {
          queue: job.queueName,
          deadLetterQueue: DEAD_LETTER_QUEUE,
          jobId: originalJobId,
          jobName: job.name,
          attemptsMade: job.attemptsMade,
          failedAt,
        },
        'Job moved to dead-letter queue',
      );

      return true;
    } catch (deadLetterError) {
      this.logger.error(
        {
          queue: job.queueName,
          deadLetterQueue: DEAD_LETTER_QUEUE,
          jobId: originalJobId,
          jobName: job.name,
          err: deadLetterError instanceof Error ? deadLetterError.message : String(deadLetterError),
        },
        'Failed to move job to dead-letter queue',
      );

      return false;
    }
  }
}
