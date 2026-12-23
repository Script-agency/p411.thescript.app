import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import { DeleteObjectCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { eq } from 'drizzle-orm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Readable } from 'node:stream';

import type { Database } from '../auth/auth.types';
import type { Env } from '../config/env.schema';
import { attachments } from '../database/schema';
import { ClamAvService } from '../files/clamav.service';
import { DRIZZLE, S3_CLIENT } from '../infrastructure/infrastructure.tokens';
import { OutboxService } from '../outbox/outbox.service';
import {
  SYSTEM_JOB_NAMES,
  SYSTEM_QUEUE,
  type AttachmentScanJobData,
  type SystemEchoJobData,
} from '../queue/queue.constants';
import { DeadLetterService } from './dead-letter.service';

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks);
}

@Processor(SYSTEM_QUEUE, {
  concurrency: 5,
})
export class SystemJobsProcessor extends WorkerHost {
  constructor(
    @InjectPinoLogger(SystemJobsProcessor.name)
    private readonly logger: PinoLogger,
    private readonly deadLetterService: DeadLetterService,
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    private readonly config: ConfigService<Env, true>,
    private readonly clamav: ClamAvService,
    private readonly outbox: OutboxService,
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
        case SYSTEM_JOB_NAMES.ATTACHMENT_SCAN: {
          return this.processAttachmentScan(job);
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

  private async processAttachmentScan(job: Job): Promise<Record<string, unknown>> {
    const data = job.data as Partial<AttachmentScanJobData>;

    if (typeof data.attachmentId !== 'string' || typeof data.storageKey !== 'string') {
      throw new Error('Invalid attachment.scan payload');
    }

    const [attachment] = await this.db
      .select()
      .from(attachments)
      .where(eq(attachments.id, data.attachmentId))
      .limit(1);

    if (!attachment) {
      this.logger.warn(
        { queue: SYSTEM_QUEUE, jobId: job.id, attachmentId: data.attachmentId },
        'Attachment scan target not found',
      );
      return { attachmentId: data.attachmentId, scanStatus: 'missing' };
    }

    if (attachment.scanStatus === 'clean' || attachment.scanStatus === 'infected') {
      return { attachmentId: attachment.id, scanStatus: attachment.scanStatus };
    }

    const result = await this.s3.send(
      new GetObjectCommand({
        Bucket: this.config.get('S3_BUCKET', { infer: true }),
        Key: attachment.storageKey,
      }),
    );

    if (!result.Body) {
      throw new Error('Attachment body is empty');
    }

    const buffer = await streamToBuffer(result.Body as Readable);
    const scanStatus = await this.clamav.scanBuffer(buffer);

    if (scanStatus === 'failed') {
      await this.updateAttachmentScanStatus(attachment.id, attachment.entryId, 'failed');
      throw new Error('ClamAV scan failed');
    }

    if (scanStatus === 'infected') {
      await this.updateAttachmentScanStatus(attachment.id, attachment.entryId, 'infected');

      try {
        await this.s3.send(
          new DeleteObjectCommand({
            Bucket: this.config.get('S3_BUCKET', { infer: true }),
            Key: attachment.storageKey,
          }),
        );
      } catch (error) {
        this.logger.warn(
          {
            queue: SYSTEM_QUEUE,
            jobId: job.id,
            attachmentId: attachment.id,
            err: error instanceof Error ? error.message : String(error),
          },
          'Failed to remove infected attachment object',
        );
      }

      return { attachmentId: attachment.id, scanStatus: 'infected' };
    }

    await this.updateAttachmentScanStatus(attachment.id, attachment.entryId, 'clean');
    return { attachmentId: attachment.id, scanStatus: 'clean' };
  }

  private async updateAttachmentScanStatus(
    attachmentId: string,
    entryId: string,
    scanStatus: 'clean' | 'infected' | 'failed',
  ): Promise<void> {
    await this.db.transaction(async (transaction) => {
      await transaction
        .update(attachments)
        .set({ scanStatus })
        .where(eq(attachments.id, attachmentId));

      await this.outbox.publish(transaction, {
        eventType: 'attachment.scanned',
        aggregateType: 'attachment',
        aggregateId: attachmentId,
        payload: {
          attachmentId,
          entryId,
          scanStatus,
        },
      });
    });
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
