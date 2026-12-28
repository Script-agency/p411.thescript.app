import { randomUUID } from 'node:crypto';

import type { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import type Redis from 'ioredis';
import type { PinoLogger } from 'nestjs-pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Database } from '../auth/auth.types';
import type { Env } from '../config/env.schema';
import type { DeadLetterJobData } from '../queue/queue.constants';
import { SearchOutboxProcessor } from './search-outbox.processor';
import type { SearchIndexerService } from './search-indexer.service';
import { SEARCH_SUGGEST_VERSION_KEY } from './search.service';

type TestEvent = {
  id: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'processing' | 'processed' | 'failed';
  attempts: number;
  availableAt: Date;
  lockedUntil: Date | null;
  processedAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type ProcessorInternals = {
  processEvent(event: TestEvent): Promise<void>;
};

type Harness = {
  internals: ProcessorInternals;
  indexer: { indexEntry: ReturnType<typeof vi.fn> };
  redis: { incr: ReturnType<typeof vi.fn> };
  logger: {
    info: ReturnType<typeof vi.fn>;
    warn: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
  };
  updates: Array<Record<string, unknown>>;
};

function createHarness(): Harness {
  const updates: Array<Record<string, unknown>> = [];
  const db = {
    update: vi.fn(() => ({
      set: vi.fn((values: Record<string, unknown>) => ({
        where: vi.fn(() => ({
          returning: vi.fn(async () => {
            updates.push(values);
            return [{ id: 'event-id' }];
          }),
        })),
      })),
    })),
  };
  const indexer = { indexEntry: vi.fn(async () => undefined) };
  const redis = { incr: vi.fn(async () => 1) };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const config = { get: vi.fn() };
  const deadLetterQueue = { add: vi.fn() };
  const processor = new SearchOutboxProcessor(
    db as unknown as Database,
    logger as unknown as PinoLogger,
    config as unknown as ConfigService<Env, true>,
    indexer as unknown as SearchIndexerService,
    deadLetterQueue as unknown as Queue<DeadLetterJobData>,
    redis as unknown as Redis,
  );

  return {
    internals: processor as unknown as ProcessorInternals,
    indexer,
    redis,
    logger,
    updates,
  };
}

function createEvent(
  overrides: Partial<TestEvent> & Pick<TestEvent, 'eventType' | 'payload'>,
): TestEvent {
  const now = new Date('2026-01-01T00:00:00.000Z');

  return {
    id: randomUUID(),
    aggregateType: 'category',
    aggregateId: 'category-1',
    status: 'processing',
    attempts: 1,
    availableAt: now,
    lockedUntil: null,
    processedAt: null,
    lastError: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('SearchOutboxProcessor taxonomy and entry lifecycle handling', () => {
  let harness: Harness;

  beforeEach(() => {
    harness = createHarness();
  });

  it('reindexes affected entries and bumps the suggestion cache version for category.updated', async () => {
    const event = createEvent({
      eventType: 'category.updated',
      aggregateId: 'category-1',
      payload: {
        categoryId: 'category-1',
        affectedEntryIds: ['entry-1', 'entry-2', 'entry-1'],
        version: 42,
      },
    });

    await harness.internals.processEvent(event);

    expect(harness.indexer.indexEntry).toHaveBeenCalledTimes(2);
    expect(harness.indexer.indexEntry).toHaveBeenNthCalledWith(1, 'entry-1', 42);
    expect(harness.indexer.indexEntry).toHaveBeenNthCalledWith(2, 'entry-2', 42);
    expect(harness.updates).toEqual([
      expect.objectContaining({
        status: 'processed',
        processedAt: expect.any(Date),
        lastError: null,
      }),
    ]);
    expect(harness.redis.incr).toHaveBeenCalledWith(SEARCH_SUGGEST_VERSION_KEY);
  });

  it.each(['category.created', 'category.updated', 'category.deleted'])(
    'marks %s with no affected entries as processed without reindexing',
    async (eventType) => {
      const event = createEvent({
        eventType,
        payload: { categoryId: 'category-1', affectedEntryIds: [], version: 7 },
      });

      await harness.internals.processEvent(event);

      expect(harness.indexer.indexEntry).not.toHaveBeenCalled();
      expect(harness.updates).toEqual([expect.objectContaining({ status: 'processed' })]);
      expect(harness.redis.incr).toHaveBeenCalledWith(SEARCH_SUGGEST_VERSION_KEY);
    },
  );

  it('still marks taxonomy events processed when Redis is unavailable', async () => {
    harness.redis.incr.mockRejectedValueOnce(new Error('redis down'));
    const event = createEvent({
      eventType: 'tag.deleted',
      aggregateType: 'tag',
      aggregateId: 'tag-1',
      payload: { tagId: 'tag-1', affectedEntryIds: ['entry-1'], version: 9 },
    });

    await harness.internals.processEvent(event);

    expect(harness.indexer.indexEntry).toHaveBeenCalledWith('entry-1', 9);
    expect(harness.updates).toEqual([expect.objectContaining({ status: 'processed' })]);
    expect(harness.logger.warn).toHaveBeenCalled();
  });

  it.each([
    'entry.published',
    'entry.unpublished',
    'entry.hidden',
    'entry.unhidden',
    'entry.deleted',
    'entry.restored',
  ])('reindexes the entry and bumps the cache version for %s', async (eventType) => {
    const event = createEvent({
      eventType,
      aggregateType: 'entry',
      aggregateId: 'entry-1',
      payload: { entryId: 'entry-1', version: 5 },
    });

    await harness.internals.processEvent(event);

    expect(harness.indexer.indexEntry).toHaveBeenCalledWith('entry-1', 5);
    expect(harness.updates).toEqual([expect.objectContaining({ status: 'processed' })]);
    expect(harness.redis.incr).toHaveBeenCalledWith(SEARCH_SUGGEST_VERSION_KEY);
  });

  it('reindexes view counter updates without bumping the suggestion cache', async () => {
    const event = createEvent({
      eventType: 'entry.viewed',
      aggregateType: 'entry',
      aggregateId: 'entry-1',
      payload: { entryId: 'entry-1', version: 12 },
    });

    await harness.internals.processEvent(event);

    expect(harness.indexer.indexEntry).toHaveBeenCalledWith('entry-1', 12);
    expect(harness.updates).toEqual([expect.objectContaining({ status: 'processed' })]);
    expect(harness.redis.incr).not.toHaveBeenCalled();
  });

  it('does not bump the suggestion cache version for entry.updated', async () => {
    const event = createEvent({
      eventType: 'entry.updated',
      aggregateType: 'entry',
      aggregateId: 'entry-1',
      payload: { entryId: 'entry-1', version: 11 },
    });

    await harness.internals.processEvent(event);

    expect(harness.indexer.indexEntry).toHaveBeenCalledWith('entry-1', 11);
    expect(harness.updates).toEqual([expect.objectContaining({ status: 'processed' })]);
    expect(harness.redis.incr).not.toHaveBeenCalled();
  });
});
