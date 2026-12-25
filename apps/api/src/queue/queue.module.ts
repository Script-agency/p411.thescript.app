import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.schema';
import { createBullRootOptions } from './queue.config';
import {
  DEAD_LETTER_JOB_OPTIONS,
  DEAD_LETTER_QUEUE,
  DEFAULT_MAIL_JOB_OPTIONS,
  DEFAULT_SYSTEM_JOB_OPTIONS,
  MAIL_QUEUE,
  SYSTEM_QUEUE,
} from './queue.constants';
import { QueueProducerService } from './queue-producer.service';

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => createBullRootOptions(config),
    }),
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
  providers: [QueueProducerService],
  exports: [QueueProducerService],
})
export class QueueModule {}
