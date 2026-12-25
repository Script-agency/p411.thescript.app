import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { MailJobData } from '../queue/queue.constants';
import { QueueProducerService } from '../queue/queue-producer.service';
import { MailDeliveryLogService } from './mail-delivery-log.service';
import { sanitizeMailError } from './mail-redaction';
import { MailTokenCipher } from './mail-token.cipher';
import type {
  PasswordResetEmailPayload,
  RoomInvitationEmailPayload,
  VerificationEmailPayload,
} from './mail.types';

export type {
  PasswordResetEmailPayload,
  RoomInvitationEmailPayload,
  VerificationEmailPayload,
} from './mail.types';

type MailEnqueueExtra = {
  roomName?: string;
  inviterName?: string;
};

/**
 * Transactional email entry point for the API process. Each request creates a
 * delivery journal row, encrypts the raw token and enqueues a BullMQ job. The
 * worker renders the Russian template and performs the actual SMTP send.
 */
@Injectable()
export class MailService {
  constructor(
    private readonly deliveries: MailDeliveryLogService,
    private readonly cipher: MailTokenCipher,
    private readonly queue: QueueProducerService,
    @InjectPinoLogger(MailService.name) private readonly logger: PinoLogger,
  ) {}

  async sendVerificationEmail(payload: VerificationEmailPayload): Promise<void> {
    await this.enqueue('email_verification', payload.to, payload.displayName, payload.token);
  }

  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<void> {
    await this.enqueue('password_reset', payload.to, payload.displayName, payload.token);
  }

  async sendRoomInvitationEmail(payload: RoomInvitationEmailPayload): Promise<void> {
    await this.enqueue('room_invitation', payload.to, payload.displayName, payload.token, {
      roomName: payload.roomName,
      inviterName: payload.inviterName,
    });
  }

  private async enqueue(
    type: MailJobData['type'],
    to: string,
    displayName: string,
    token: string,
    extra: MailEnqueueExtra = {},
  ): Promise<void> {
    const delivery = await this.deliveries.createQueued({ type, recipient: to });

    try {
      // The raw token exists only in API memory and in the worker after
      // decryption; job.data and mail_deliveries store the ciphertext only.
      const tokenCiphertext = this.cipher.encrypt(token);
      const data: MailJobData = {
        deliveryId: delivery.id,
        type,
        to,
        displayName,
        tokenCiphertext,
        ...(extra.roomName !== undefined ? { roomName: extra.roomName } : {}),
        ...(extra.inviterName !== undefined ? { inviterName: extra.inviterName } : {}),
      };

      await this.queue.enqueueMailJob(data);
      this.logger.info({ deliveryId: delivery.id, type }, 'Mail delivery queued');
    } catch (error) {
      const sanitized = sanitizeMailError(error, { secrets: [token] });

      try {
        await this.deliveries.markFailure(delivery.id, {
          attempts: 0,
          error: sanitized,
          final: true,
        });
      } catch (markError) {
        this.logger.error(
          { deliveryId: delivery.id, err: sanitizeMailError(markError) },
          'Failed to mark mail delivery as failed',
        );
      }

      this.logger.error(
        { deliveryId: delivery.id, type, err: sanitized },
        'Failed to enqueue mail delivery',
      );
      // The original error may contain the raw token, so only the sanitized
      // message is propagated; attaching it as `cause` would leak the secret.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(sanitized);
    }
  }
}
