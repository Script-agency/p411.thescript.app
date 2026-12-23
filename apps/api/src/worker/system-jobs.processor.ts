import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { SYSTEM_JOB_NAMES, SYSTEM_QUEUE, type SystemEchoJobData } from '../queue/queue.constants';
import { DeadLetterService } from './dead-letter.service';

@Processor(SYSTEM_QUEUE, {
  concurrency: 5,
})
export class SystemJobsProcessor extends WorkerHost {
  constructor(
    @InjectPinoLogger(SystemJobsProcessor.name)
    private readonly logger: PinoLogger,
    private readonly deadLetterService: DeadLetterService,
  ) {
    super();
  }

  override async process(job: Job): Promise<Record<string, unknown>> {
    const startedAt = Date.now();

    try {
      switch (job.name) {
        case SYSTEM_JOB_NAMES.ECHO: {
          const data = job.data as Partial<SystemEchoJobData>;

          if (typeof data.message !== 'string' || data.message.length === 0) {
            throw new Error('Invalid system.echo payload');
          }

          const result = {
            message: data.message,
            processedAt: new Date().toISOString(),
          };

          this.logger.info(
            {
              queue: SYSTEM_QUEUE,
              jobId: job.id,
              jobName: job.name,
              attemptsMade: job.attemptsMade,
              durationMs: Date.now() - startedAt,
              correlationId: data.correlationId,
            },
            'System job completed',
          );

          return result;
        }
        default:
          throw new Error(`Unsupported system job: ${job.name}`);
      }
    } catch (error) {
      this.logger.warn(
        {
          queue: SYSTEM_QUEUE,
          jobId: job.id,
          jobName: job.name,
          attemptsMade: job.attemptsMade,
          durationMs: Date.now() - startedAt,
          err: error instanceof Error ? error.message : String(error),
        },
        'System job failed',
      );

      throw error;
    }
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job, error: Error): Promise<void> {
    await this.deadLetterService.handleFailure(job, error);
  }

  @OnWorkerEvent('error')
  onWorkerError(error: Error): void {
    this.logger.error(
      {
        queue: SYSTEM_QUEUE,
        err: error.message,
      },
      'Queue worker error',
    );
  }
}
