import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';

import { createLoggerParams } from '../common/logging/logger.config';
import { appConfigOptions } from '../config/config.options';
import type { Env } from '../config/env.schema';
import { EntryPurgeModule } from '../entries/entry-purge.module';
import { ClamAvModule } from '../files/clamav.module';
import { InfrastructureModule } from '../infrastructure/infrastructure.module';
import { MailDeliveryModule } from '../mail/mail-delivery.module';
import { OutboxModule } from '../outbox/outbox.module';
import { createBullRootOptions } from '../queue/queue.config';
import { SearchModule } from '../search/search.module';
import { SearchOutboxProcessor } from '../search/search-outbox.processor';
import {
  DEAD_LETTER_JOB_OPTIONS,
  DEAD_LETTER_QUEUE,
  DEFAULT_MAIL_JOB_OPTIONS,
  DEFAULT_SYSTEM_JOB_OPTIONS,
  MAIL_QUEUE,
  SYSTEM_QUEUE,
} from '../queue/queue.constants';
import { DeadLetterMaintenanceService } from './dead-letter-maintenance.service';
import { DeadLetterService } from './dead-letter.service';
import { LoginAuditCleanupService } from './login-audit-cleanup.service';
import { ExpiredEntriesCleanupService } from './expired-entries-cleanup.service';
import { MailProcessor } from './mail.processor';
import { QueueMetricsService } from './queue-metrics.service';
import { SystemJobsProcessor } from './system-jobs.processor';

@Module({
  imports: [
    ConfigModule.forRoot(appConfigOptions),
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => createLoggerParams(config),
    }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => createBullRootOptions(config),
    }),
    InfrastructureModule,
    ClamAvModule,
    EntryPurgeModule,
    MailDeliveryModule,
    OutboxModule,
    SearchModule,
    BullModule.registerQueue({
      name: SYSTEM_QUEUE,
      defaultJobOptions: DEFAULT_SYSTEM_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: MAIL_QUEUE,
      defaultJobOptions: DEFAULT_MAIL_JOB_OPTIONS,
    }),
    BullModule.registerQueue({
      name: DEAD_LETTER_QUEUE,
      defaultJobOptions: DEAD_LETTER_JOB_OPTIONS,
    }),
  ],
  providers: [
    DeadLetterService,
    DeadLetterMaintenanceService,
    LoginAuditCleanupService,
    SystemJobsProcessor,
    QueueMetricsService,
    SearchOutboxProcessor,
    ExpiredEntriesCleanupService,
    MailProcessor,
  ],
})
export class WorkerModule {}
