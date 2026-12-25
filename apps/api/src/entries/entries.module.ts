import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { OutboxModule } from '../outbox/outbox.module';
import { SettingsModule } from '../settings/settings.module';
import { EntriesController } from './entries.controller';
import { EntriesService } from './entries.service';
import { EntryPurgeModule } from './entry-purge.module';
import { MeEntriesController } from './me-entries.controller';

@Module({
  imports: [AuthModule, AuditModule, OutboxModule, SettingsModule, EntryPurgeModule],
  controllers: [EntriesController, MeEntriesController],
  providers: [EntriesService],
  exports: [EntriesService],
})
export class EntriesModule {}
