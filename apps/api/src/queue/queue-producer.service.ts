import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Job, JobsOptions, Queue } from 'bullmq';

import { SYSTEM_QUEUE, type SystemJobData, type SystemJobName } from './queue.constants';

@Injectable()
export class QueueProducerService {
  constructor(
    @InjectQueue(SYSTEM_QUEUE) private readonly systemQueue: Queue<SystemJobData>,
    @InjectPinoLogger(QueueProducerService.name) private readonly logger: PinoLogger,
  ) {}

  async enqueueSystemJob(
    name: SystemJobName,
    data: SystemJobData,
    options: JobsOptions = {},
  ): Promise<Job<SystemJobData>> {
    const job = await this.systemQueue.add(name, data, options);

    this.logger.info(
      {
        queue: SYSTEM_QUEUE,
        jobId: job.id,
        jobName: name,
        correlationId: data.correlationId,
      },
      'Queue job enqueued',
    );

    return job;
  }
}
