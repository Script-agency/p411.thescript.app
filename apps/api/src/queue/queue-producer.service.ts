import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Job, JobsOptions, Queue } from 'bullmq';

import {
  MAIL_JOB_NAMES,
  MAIL_QUEUE,
  SYSTEM_QUEUE,
  type MailJobData,
  type SystemJobData,
  type SystemJobName,
} from './queue.constants';

@Injectable()
export class QueueProducerService {
  constructor(
    @InjectQueue(SYSTEM_QUEUE) private readonly systemQueue: Queue<SystemJobData>,
    @InjectPinoLogger(QueueProducerService.name) private readonly logger: PinoLogger,
    // Optional so existing unit/integration callers that only exercise the
    // system queue can construct the producer without a mail queue instance.
    @InjectQueue(MAIL_QUEUE) private readonly mailQueue?: Queue<MailJobData>,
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

  async enqueueMailJob(data: MailJobData, options: JobsOptions = {}): Promise<Job<MailJobData>> {
    if (!this.mailQueue) {
      throw new Error('Mail queue is not configured');
    }

    const job = await this.mailQueue.add(MAIL_JOB_NAMES.SEND, data, {
      ...options,
      // Idempotency: the delivery journal id is the BullMQ job id.
      jobId: data.deliveryId,
    });

    this.logger.info(
      {
        queue: MAIL_QUEUE,
        jobId: job.id,
        jobName: MAIL_JOB_NAMES.SEND,
        type: data.type,
        deliveryId: data.deliveryId,
      },
      'Mail job enqueued',
    );

    return job;
  }
}
