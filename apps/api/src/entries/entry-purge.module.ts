import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { OutboxModule } from '../outbox/outbox.module';
import { SettingsModule } from '../settings/settings.module';
import { EntryPurgeService } from './entry-purge.service';

@Module({
  imports: [AuditModule, OutboxModule, SettingsModule],
  providers: [EntryPurgeService],
  exports: [EntryPurgeService],
})
export class EntryPurgeModule {}
