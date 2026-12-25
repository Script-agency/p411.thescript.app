import { Module } from '@nestjs/common';

import { QueueModule } from '../queue/queue.module';
import { MailDeliveryModule } from './mail-delivery.module';
import { MailService } from './mail.service';

@Module({
  imports: [QueueModule, MailDeliveryModule],
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
