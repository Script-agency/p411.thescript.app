import { Module } from '@nestjs/common';

import { QueueModule } from '../queue/queue.module';
import { AttachmentsController } from './attachments.controller';
import { AttachmentsService } from './attachments.service';
import { FilePolicyService } from './file-policy.service';

@Module({
  imports: [QueueModule],
  controllers: [AttachmentsController],
  providers: [AttachmentsService, FilePolicyService],
  exports: [FilePolicyService],
})
export class FilesModule {}
