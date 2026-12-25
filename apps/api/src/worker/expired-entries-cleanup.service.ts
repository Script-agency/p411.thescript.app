import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { Env } from '../config/env.schema';
import { EntryPurgeService } from '../entries/entry-purge.service';

const PURGE_BATCH_SIZE = 100;

@Injectable()
export class ExpiredEntriesCleanupService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @InjectPinoLogger(ExpiredEntriesCleanupService.name)
    private readonly logger: PinoLogger,
    private readonly config: ConfigService<Env, true>,
    private readonly purge: EntryPurgeService,
  ) {}

  onModuleInit(): void {
    const interval = this.config.get('ENTRY_PURGE_POLL_INTERVAL_MS', {
      infer: true,
    });

    if (interval <= 0) {
      return;
    }

    this.timer = setInterval(() => {
      void this.tick();
    }, interval);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runCleanup(): Promise<number> {
    return this.purge.purgeExpired(PURGE_BATCH_SIZE);
  }

  private async tick(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      const purged = await this.runCleanup();

      if (purged > 0) {
        this.logger.info({ purged }, 'Expired entries purged');
      }
    } catch (error) {
      this.logger.error(
        {
          err: error instanceof Error ? error.message : String(error),
        },
        'Expired entries cleanup failed',
      );
    } finally {
      this.running = false;
    }
  }
}
