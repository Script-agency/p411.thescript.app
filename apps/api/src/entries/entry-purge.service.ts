import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { and, asc, eq, isNotNull, lt } from 'drizzle-orm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { AuditService, type AuditRequestContext } from '../audit/audit.service';
import type { Database } from '../auth/auth.types';
import type { Env } from '../config/env.schema';
import { attachments, entries } from '../database/schema';
import { DRIZZLE, S3_CLIENT } from '../infrastructure/infrastructure.tokens';
import { OutboxService } from '../outbox/outbox.service';
import { SettingsService } from '../settings/settings.service';

export type PurgeEntryOptions = {
  actorId?: string | null;
  context?: AuditRequestContext;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PURGE_BATCH_SIZE = 100;

@Injectable()
export class EntryPurgeService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    private readonly config: ConfigService<Env, true>,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    @InjectPinoLogger(EntryPurgeService.name) private readonly logger: PinoLogger,
  ) {}

  /**
   * Physically removes an entry that is already soft-deleted. The database
   * cleanup, `entry.deleted` outbox event and `entry.purged` audit record are
   * committed atomically; S3 objects are removed afterwards on a best-effort
   * basis. Returns `false` when the entry is missing or not deleted.
   */
  async purgeEntry(id: string, options: PurgeEntryOptions = {}): Promise<boolean> {
    const storageKeys = await this.db.transaction(async (transaction) => {
      const [entry] = await transaction
        .select()
        .from(entries)
        .where(eq(entries.id, id))
        .limit(1)
        .for('update');

      if (!entry || entry.status !== 'deleted') {
        return null;
      }

      const attachmentRows = await transaction
        .select({ storageKey: attachments.storageKey })
        .from(attachments)
        .where(eq(attachments.entryId, id));

      // Foreign keys cascade to attachments, entry_tags and comments.
      await transaction.delete(entries).where(eq(entries.id, id));

      await this.outbox.publish(transaction, {
        eventType: 'entry.deleted',
        aggregateType: 'entry',
        aggregateId: id,
        payload: { entryId: id },
      });
      await this.audit.record(
        {
          actorId: options.actorId ?? null,
          action: AUDIT_ACTIONS.ENTRY_PURGED,
          targetType: 'entry',
          targetId: id,
          metadata: {
            authorId: entry.authorId,
            title: entry.title,
            previousStatus: entry.status,
            deletedFromStatus: entry.deletedFromStatus,
            deletedAt: entry.deletedAt,
            attachmentCount: attachmentRows.length,
          },
          ip: options.context?.ip ?? null,
          userAgent: options.context?.userAgent ?? null,
        },
        transaction,
      );

      return attachmentRows.map((row) => row.storageKey);
    });

    if (storageKeys === null) {
      return false;
    }

    await Promise.all(storageKeys.map((storageKey) => this.deleteObjectQuietly(storageKey)));

    return true;
  }

  /**
   * Purges soft-deleted entries whose restore window has expired according to
   * the current platform settings. Returns the number of purged entries.
   */
  async purgeExpired(limit = DEFAULT_PURGE_BATCH_SIZE): Promise<number> {
    const batchSize = Math.max(0, Math.trunc(limit));

    if (batchSize === 0) {
      return 0;
    }

    const { limits } = await this.settings.getSettings();
    const cutoff = new Date(Date.now() - limits.restoreWindowDays * DAY_MS);

    const rows = await this.db
      .select({ id: entries.id })
      .from(entries)
      .where(
        and(
          eq(entries.status, 'deleted'),
          isNotNull(entries.deletedAt),
          lt(entries.deletedAt, cutoff),
        ),
      )
      .orderBy(asc(entries.deletedAt), asc(entries.id))
      .limit(batchSize);

    let purged = 0;

    for (const row of rows) {
      if (await this.purgeEntry(row.id, { actorId: null })) {
        purged += 1;
      }
    }

    return purged;
  }

  private async deleteObjectQuietly(storageKey: string): Promise<void> {
    try {
      await this.s3.send(
        new DeleteObjectCommand({
          Bucket: this.config.get('S3_BUCKET', { infer: true }),
          Key: storageKey,
        }),
      );
    } catch (error) {
      this.logger.warn(
        {
          storageKey,
          err: error instanceof Error ? error.message : String(error),
        },
        'Failed to remove attachment object after entry purge',
      );
    }
  }
}
