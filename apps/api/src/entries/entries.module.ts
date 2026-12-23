import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { EntriesController } from './entries.controller';
import { EntriesService } from './entries.service';
import { MeEntriesController } from './me-entries.controller';

@Module({
  imports: [AuthModule],
  controllers: [EntriesController, MeEntriesController],
  providers: [EntriesService],
  exports: [EntriesService],
})
export class EntriesModule {}
