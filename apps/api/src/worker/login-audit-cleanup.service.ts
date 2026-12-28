import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { and, inArray, lt } from 'drizzle-orm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { AUDIT_ACTIONS } from '../audit/audit.actions';
import type { Database } from '../auth/auth.types';
import { auditLogs } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';

export const LOGIN_AUDIT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
export const LOGIN_AUDIT_CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class LoginAuditCleanupService implements OnModuleInit, OnModuleDestroy {
  private interval: ReturnType<typeof setInterval> | undefined;

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @InjectPinoLogger(LoginAuditCleanupService.name)
    private readonly logger: PinoLogger,
  ) {}

  onModuleInit(): void {
    void this.tick();
    this.interval = setInterval(() => {
      void this.tick();
    }, LOGIN_AUDIT_CLEANUP_INTERVAL_MS);
    this.interval.unref();
  }

  onModuleDestroy(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = undefined;
    }
  }

  async cleanupExpired(now = Date.now()): Promise<number> {
    const cutoff = new Date(now - LOGIN_AUDIT_RETENTION_MS);
    const deleted = await this.db
      .delete(auditLogs)
      .where(
        and(
          inArray(auditLogs.action, [
            AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
            AUDIT_ACTIONS.AUTH_LOGIN_SUCCEEDED,
          ]),
          lt(auditLogs.createdAt, cutoff),
        ),
      )
      .returning({ id: auditLogs.id });

    if (deleted.length > 0) {
      this.logger.info({ deleted: deleted.length }, 'Expired login audit events cleaned up');
    }

    return deleted.length;
  }

  private async tick(): Promise<void> {
    try {
      await this.cleanupExpired();
    } catch (error) {
      this.logger.warn(
        { err: error instanceof Error ? error.message : String(error) },
        'Login audit cleanup failed',
      );
    }
  }
}
