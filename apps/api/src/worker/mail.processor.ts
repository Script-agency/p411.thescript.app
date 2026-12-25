import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { Env } from '../config/env.schema';
import { MailDeliveryLogService } from '../mail/mail-delivery-log.service';
import { sanitizeMailError } from '../mail/mail-redaction';
import { renderMailContent } from '../mail/mail.templates';
import { MailTokenCipher } from '../mail/mail-token.cipher';
import { MAIL_PROVIDER, type MailProvider } from '../mail/mail.provider';
import { MAIL_TYPES, type MailType } from '../mail/mail.types';
import { MAIL_JOB_NAMES, MAIL_QUEUE, type MailJobData } from '../queue/queue.constants';
import { DeadLetterService } from './dead-letter.service';

type MailJob = Job<MailJobData>;

function isMailType(value: unknown): value is MailType {
  return typeof value === 'string' && (MAIL_TYPES as readonly string[]).includes(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

@Processor(MAIL_QUEUE, {
  concurrency: 5,
})
export class MailProcessor extends WorkerHost {
  constructor(
    @InjectPinoLogger(MailProcessor.name) private readonly logger: PinoLogger,
    private readonly config: ConfigService<Env, true>,
    private readonly deliveries: MailDeliveryLogService,
    private readonly cipher: MailTokenCipher,
    @Inject(MAIL_PROVIDER) private readonly provider: MailProvider,
    private readonly deadLetterService: DeadLetterService,
  ) {
    super();
  }

  override async process(job: MailJob): Promise<Record<string, unknown>> {
    if (job.name !== MAIL_JOB_NAMES.SEND) {
      throw new Error('Unsupported mail job');
    }

    const data = this.parseJobData(job.data);
    const startedAt = Date.now();
    const attempts = job.attemptsMade + 1;
    const maxAttempts = job.opts.attempts ?? 1;
    const finalAttempt = attempts >= maxAttempts;
    let token: string | null = null;
    let link: string | null = null;

    try {
      await this.deliveries.markAttempt(data.deliveryId, attempts);

      token = this.cipher.decrypt(data.tokenCiphertext);
      const rendered = renderMailContent(data.type, {
        webOrigin: this.config.get('WEB_ORIGIN', { infer: true }),
        token,
        displayName: data.displayName,
        roomName: data.roomName,
        inviterName: data.inviterName,
      });
      link = rendered.link;

      const result = await this.provider.send({
        to: data.to,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });
      const providerMessageId = result.messageId || null;

      await this.deliveries.markSent(data.deliveryId, providerMessageId);

      this.logger.info(
        {
          queue: MAIL_QUEUE,
          jobId: job.id,
          deliveryId: data.deliveryId,
          type: data.type,
          attemptsMade: job.attemptsMade,
          durationMs: Date.now() - startedAt,
        },
        'Mail job completed',
      );

      return {
        deliveryId: data.deliveryId,
        status: 'sent',
        providerMessageId,
      };
    } catch (error) {
      // Raw token and link are only known here; include them in redaction so
      // SMTP errors, logs, lastError and DLQ cannot expose them.
      const secrets = [token, link].filter(
        (value): value is string => typeof value === 'string' && value.length > 0,
      );
      const sanitized = sanitizeMailError(error, { secrets });

      try {
        await this.deliveries.markFailure(data.deliveryId, {
          attempts,
          error: sanitized,
          final: finalAttempt,
        });
      } catch (markError) {
        this.logger.error(
          {
            queue: MAIL_QUEUE,
            jobId: job.id,
            deliveryId: data.deliveryId,
            err: sanitizeMailError(markError),
          },
          'Failed to record mail delivery failure',
        );
      }

      this.logger.warn(
        {
          queue: MAIL_QUEUE,
          jobId: job.id,
          deliveryId: data.deliveryId,
          type: data.type,
          attempts,
          final: finalAttempt,
          durationMs: Date.now() - startedAt,
          err: sanitized,
        },
        'Mail job failed',
      );

      // Throwing a sanitized error keeps BullMQ failedReason and DLQ clean.
      // The original provider error is intentionally not attached as `cause`:
      // it may contain the raw token or link.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(sanitized);
    }
  }

  private parseJobData(raw: unknown): MailJobData {
    if (typeof raw !== 'object' || raw === null) {
      throw new Error('Invalid mail job payload');
    }

    const candidate = raw as Partial<MailJobData>;

    if (
      !isNonEmptyString(candidate.deliveryId) ||
      !isMailType(candidate.type) ||
      !isNonEmptyString(candidate.to) ||
      typeof candidate.displayName !== 'string' ||
      !isNonEmptyString(candidate.tokenCiphertext)
    ) {
      throw new Error('Invalid mail job payload');
    }

    return {
      deliveryId: candidate.deliveryId,
      type: candidate.type,
      to: candidate.to,
      displayName: candidate.displayName,
      tokenCiphertext: candidate.tokenCiphertext,
      ...(typeof candidate.roomName === 'string' ? { roomName: candidate.roomName } : {}),
      ...(typeof candidate.inviterName === 'string' ? { inviterName: candidate.inviterName } : {}),
    };
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job, error: Error): Promise<void> {
    await this.deadLetterService.handleFailure(job, error);
  }

  @OnWorkerEvent('error')
  onWorkerError(error: Error): void {
    this.logger.error({ queue: MAIL_QUEUE, err: sanitizeMailError(error) }, 'Mail worker error');
  }
}
