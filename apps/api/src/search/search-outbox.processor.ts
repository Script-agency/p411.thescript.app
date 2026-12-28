import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Queue } from 'bullmq';
import { and, asc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type Redis from 'ioredis';

import type { Database } from '../auth/auth.types';
import type { Env } from '../config/env.schema';
import { entryTags, outboxEvents } from '../database/schema';
import { DRIZZLE, REDIS_CLIENT } from '../infrastructure/infrastructure.tokens';
import {
  DEAD_LETTER_QUEUE,
  createDeadLetterJobId,
  type DeadLetterJobData,
} from '../queue/queue.constants';
import { SearchIndexerService } from './search-indexer.service';
import { SEARCH_SUGGEST_VERSION_KEY } from './search.service';

const BATCH_SIZE = 20;
const MAX_ATTEMPTS = 5;
const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 60_000;
const PROCESSING_LEASE_MS = 5 * 60_000;

// Suggestion cache is versioned in Redis; these events change which entries
// and tags can appear in suggestions, so the version must be bumped after
// processing. `entry.updated` only changes content of existing entries and is
// intentionally not included.
const SUGGESTION_CACHE_EVENT_TYPES = new Set([
  'entry.published',
  'entry.unpublished',
  'entry.hidden',
  'entry.unhidden',
  'entry.deleted',
  'entry.restored',
  'tag.renamed',
  'tag.merged',
  'tag.deleted',
  'category.created',
  'category.updated',
  'category.deleted',
]);

type OutboxEvent = typeof outboxEvents.$inferSelect;
type ClaimedOutboxEvent = OutboxEvent & { attempts: number };

@Injectable()
export class SearchOutboxProcessor implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @InjectPinoLogger(SearchOutboxProcessor.name)
    private readonly logger: PinoLogger,
    private readonly config: ConfigService<Env, true>,
    private readonly indexer: SearchIndexerService,
    @InjectQueue(DEAD_LETTER_QUEUE)
    private readonly deadLetterQueue: Queue<DeadLetterJobData>,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  onModuleInit(): void {
    const interval = this.config.get('SEARCH_OUTBOX_POLL_INTERVAL_MS', {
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

  async processBatch(): Promise<number> {
    const events = await this.claimBatch();

    for (const event of events) {
      await this.processEvent(event);
    }

    if (events.length > 0) {
      const lagMs = await this.getLagMs();

      this.logger.info(
        {
          events: events.length,
          lagMs,
        },
        'Search outbox batch processed',
      );
    }

    return events.length;
  }

  async getLagMs(): Promise<number> {
    const [oldest] = await this.db
      .select({ createdAt: outboxEvents.createdAt })
      .from(outboxEvents)
      .where(inArray(outboxEvents.status, ['pending', 'processing']))
      .orderBy(asc(outboxEvents.createdAt))
      .limit(1);

    return oldest ? Math.max(0, Date.now() - oldest.createdAt.getTime()) : 0;
  }

  private async tick(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      await this.processBatch();
    } catch (error) {
      this.logger.error(
        {
          err: error instanceof Error ? error.message : String(error),
        },
        'Search outbox polling failed',
      );
    } finally {
      this.running = false;
    }
  }

  private async claimBatch(): Promise<ClaimedOutboxEvent[]> {
    const now = new Date();
    const lockedUntil = new Date(now.getTime() + PROCESSING_LEASE_MS);

    return this.db.transaction(async (transaction) => {
      const rows = await transaction
        .select()
        .from(outboxEvents)
        .where(
          or(
            and(eq(outboxEvents.status, 'pending'), lte(outboxEvents.availableAt, now)),
            and(
              eq(outboxEvents.status, 'processing'),
              or(isNull(outboxEvents.lockedUntil), lte(outboxEvents.lockedUntil, now)),
            ),
          ),
        )
        .orderBy(asc(outboxEvents.createdAt), asc(outboxEvents.id))
        .limit(BATCH_SIZE)
        .for('update', { skipLocked: true });

      if (rows.length === 0) {
        return [];
      }

      const ids = rows.map((row) => row.id);
      await transaction
        .update(outboxEvents)
        .set({
          status: 'processing',
          attempts: sql`${outboxEvents.attempts} + 1`,
          lockedUntil,
          updatedAt: now,
        })
        .where(inArray(outboxEvents.id, ids));

      return rows.map((row) => ({
        ...row,
        attempts: row.attempts + 1,
        lockedUntil,
      }));
    });
  }

  private async processEvent(event: ClaimedOutboxEvent): Promise<void> {
    const payload = event.payload;
    const version =
      typeof payload.version === 'number' ? payload.version : event.createdAt.getTime();

    try {
      switch (event.eventType) {
        case 'entry.created':
        case 'entry.updated':
        case 'entry.viewed':
        case 'entry.published':
        case 'entry.unpublished':
        case 'entry.hidden':
        case 'entry.unhidden':
        case 'entry.restored':
        case 'entry.deleted': {
          const entryId = this.stringPayload(payload.entryId) ?? event.aggregateId;
          await this.indexer.indexEntry(entryId, version);
          break;
        }
        case 'attachment.scanned': {
          const entryId = this.stringPayload(payload.entryId);

          if (!entryId) {
            throw new Error('attachment.scanned payload is missing entryId');
          }

          await this.indexer.indexEntry(entryId, version);
          break;
        }
        case 'tag.renamed':
        case 'tag.merged':
        case 'tag.deleted':
        case 'category.created':
        case 'category.updated':
        case 'category.deleted': {
          const entryIds = await this.resolveAffectedEntryIds(event);
          const uniqueEntryIds = [...new Set(entryIds)];

          for (const entryId of uniqueEntryIds) {
            await this.indexer.indexEntry(entryId, version);
          }

          break;
        }
        default:
          throw new Error(`Unsupported outbox event: ${event.eventType}`);
      }

      const processed = await this.markProcessed(event);

      if (processed && SUGGESTION_CACHE_EVENT_TYPES.has(event.eventType)) {
        await this.bumpSuggestionCacheVersion(event.eventType);
      }
    } catch (error) {
      await this.markFailed(event, error);
    }
  }

  private async bumpSuggestionCacheVersion(eventType: string): Promise<void> {
    try {
      await this.redis.incr(SEARCH_SUGGEST_VERSION_KEY);
    } catch (error) {
      this.logger.warn(
        {
          eventType,
          err: error instanceof Error ? error.message : String(error),
        },
        'Failed to bump search suggestion cache version',
      );
    }
  }

  private async resolveAffectedEntryIds(event: ClaimedOutboxEvent): Promise<string[]> {
    const payloadEntryIds = event.payload.affectedEntryIds;

    if (Array.isArray(payloadEntryIds)) {
      return payloadEntryIds.filter((entryId): entryId is string => typeof entryId === 'string');
    }

    if (event.eventType === 'tag.renamed') {
      const tagId = this.stringPayload(event.payload.tagId) ?? event.aggregateId;
      const rows = await this.db
        .select({ entryId: entryTags.entryId })
        .from(entryTags)
        .where(eq(entryTags.tagId, tagId));
      return rows.map((row) => row.entryId);
    }

    if (event.eventType === 'tag.merged') {
      const targetTagId = this.stringPayload(event.payload.targetTagId);

      if (targetTagId) {
        const rows = await this.db
          .select({ entryId: entryTags.entryId })
          .from(entryTags)
          .where(eq(entryTags.tagId, targetTagId));
        return rows.map((row) => row.entryId);
      }
    }

    return [];
  }

  private async markProcessed(event: ClaimedOutboxEvent): Promise<boolean> {
    const now = new Date();
    const updated = await this.db
      .update(outboxEvents)
      .set({
        status: 'processed',
        processedAt: now,
        lockedUntil: null,
        lastError: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(outboxEvents.id, event.id),
          eq(outboxEvents.status, 'processing'),
          eq(outboxEvents.attempts, event.attempts),
        ),
      )
      .returning({ id: outboxEvents.id });

    if (updated.length === 0) {
      this.logger.warn(
        { eventId: event.id, attempts: event.attempts },
        'Outbox event claim was superseded by another worker',
      );
      return false;
    }

    return true;
  }

  private async markFailed(event: ClaimedOutboxEvent, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    const now = new Date();
    const exhausted = event.attempts >= MAX_ATTEMPTS;
    const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, event.attempts - 1));
    const updated = await this.db
      .update(outboxEvents)
      .set(
        exhausted
          ? {
              status: 'failed',
              lockedUntil: null,
              lastError: message,
              updatedAt: now,
            }
          : {
              status: 'pending',
              availableAt: new Date(now.getTime() + delay),
              lockedUntil: null,
              lastError: message,
              updatedAt: now,
            },
      )
      .where(
        and(
          eq(outboxEvents.id, event.id),
          eq(outboxEvents.status, 'processing'),
          eq(outboxEvents.attempts, event.attempts),
        ),
      )
      .returning({ id: outboxEvents.id });

    if (updated.length === 0) {
      this.logger.warn(
        { eventId: event.id, attempts: event.attempts },
        'Outbox event failure was ignored because the claim was superseded',
      );
      return;
    }

    if (!exhausted) {
      return;
    }

    try {
      await this.deadLetterQueue.add(
        'dead-letter',
        {
          originalQueue: 'outbox_events',
          originalJobId: event.id,
          originalJobName: event.eventType,
          data: event.payload,
          failedReason: message,
          attemptsMade: event.attempts,
          failedAt: now.toISOString(),
        },
        {
          jobId: createDeadLetterJobId(`outbox-${event.id}`),
        },
      );
    } catch (deadLetterError) {
      this.logger.error(
        {
          eventId: event.id,
          err: deadLetterError instanceof Error ? deadLetterError.message : String(deadLetterError),
        },
        'Failed to enqueue outbox event to dead-letter queue',
      );
    }
  }

  private stringPayload(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 ? value : null;
  }
}
