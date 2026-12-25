import { Module } from '@nestjs/common';

import { MailDeliveryLogService } from './mail-delivery-log.service';
import { MAIL_PROVIDER } from './mail.provider';
import { MailTokenCipher } from './mail-token.cipher';
import { SmtpMailProvider } from './smtp-mail.provider';

/**
 * Shared mail infrastructure used by both the API producer and the worker
 * processor. Kept separate from MailModule so the worker does not register the
 * API-only BullMQ producer/root configuration twice.
 */
@Module({
  providers: [
    MailDeliveryLogService,
    MailTokenCipher,
    SmtpMailProvider,
    {
      provide: MAIL_PROVIDER,
      useExisting: SmtpMailProvider,
    },
  ],
  exports: [MailDeliveryLogService, MailTokenCipher, MAIL_PROVIDER],
})
export class MailDeliveryModule {}
