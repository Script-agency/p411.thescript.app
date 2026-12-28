import { randomUUID } from 'node:crypto';

import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Client } from '@elastic/elasticsearch';
import type { Queue } from 'bullmq';
import { eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import {
  auditLogs,
  entries,
  outboxEvents,
  tags,
  users,
  type DatabaseSchema,
} from '../src/database/schema';
import type { CreateEntryDto } from '../src/entries/dto/create-entry.dto';
import { EntriesService } from '../src/entries/entries.service';
import { ELASTICSEARCH_CLIENT, DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import type { SearchOutboxProcessor } from '../src/search/search-outbox.processor';
import { TagsService } from '../src/tags/tags.service';
import {
  DEAD_LETTER_QUEUE,
  createDeadLetterJobId,
  type DeadLetterJobData,
} from '../src/queue/queue.constants';

const runSyncTests = process.env.RUN_SEARCH_TESTS === '1' && Boolean(process.env.ELASTICSEARCH_URL);
const POLL_INTERVAL_MS = 100;

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(
  action: () => Promise<T>,
  predicate: (value: T) => boolean,
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const value = await action();

    if (predicate(value)) {
      return value;
    }

    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error('Condition was not reached before 30 seconds');
}

function errorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('meta' in error)) {
    return undefined;
  }

  return (error as { meta?: { statusCode?: number } }).meta?.statusCode;
}

describe.skipIf(!runSyncTests)('Search outbox synchronization integration', () => {
  let apiApp: INestApplicationContext;
  let workerApp: INestApplicationContext;
  let db: NodePgDatabase<DatabaseSchema>;
  let client: Client;
  let entriesService: EntriesService;
  let tagsService: TagsService;
  let processor: SearchOutboxProcessor;
  let deadLetterQueue: Queue<DeadLetterJobData>;
  const createdEntryIds: string[] = [];
  const createdTagIds: string[] = [];
  const createdOutboxEventIds: string[] = [];
  let createdUserId: string | null = null;

  beforeAll(async () => {
    process.env.SEARCH_OUTBOX_POLL_INTERVAL_MS = String(POLL_INTERVAL_MS);
    apiApp = await NestFactory.createApplicationContext(AppModule, { logger: false });
    db = apiApp.get(DRIZZLE);
    client = apiApp.get(ELASTICSEARCH_CLIENT);
    entriesService = apiApp.get(EntriesService);
    tagsService = apiApp.get(TagsService);

    // SearchIndexService.onApplicationBootstrap creates the index and alias
    // before the app context is ready; tests rely on that startup behavior.
    const [{ WorkerModule }, { SearchOutboxProcessor: SearchOutboxProcessorClass }] =
      await Promise.all([
        import('../src/worker/worker.module'),
        import('../src/search/search-outbox.processor'),
      ]);
    workerApp = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
    processor = workerApp.get(SearchOutboxProcessorClass);
    deadLetterQueue = workerApp.get<Queue<DeadLetterJobData>>(getQueueToken(DEAD_LETTER_QUEUE));
  });

  afterAll(async () => {
    await workerApp?.close();

    if (createdEntryIds.length > 0) {
      await db.delete(outboxEvents).where(inArray(outboxEvents.aggregateId, createdEntryIds));

      for (const entryId of createdEntryIds) {
        try {
          await client.delete({ index: 'entries', id: entryId });
        } catch {
          // The document may already be absent.
        }
      }

      await db.delete(entries).where(inArray(entries.id, createdEntryIds));
    }

    if (createdTagIds.length > 0) {
      await db.delete(outboxEvents).where(inArray(outboxEvents.aggregateId, createdTagIds));
      await db.delete(tags).where(inArray(tags.id, createdTagIds));
    }

    if (createdOutboxEventIds.length > 0) {
      await db.delete(outboxEvents).where(inArray(outboxEvents.id, createdOutboxEventIds));

      for (const eventId of createdOutboxEventIds) {
        await deadLetterQueue
          ?.remove(createDeadLetterJobId(`outbox-${eventId}`))
          .catch(() => undefined);
      }
    }

    if (createdUserId) {
      await db.delete(auditLogs).where(inArray(auditLogs.actorId, [createdUserId]));
      await db.delete(users).where(eq(users.id, createdUserId));
    }

    await apiApp?.close();
  });

  async function getIndexedDocument(entryId: string): Promise<Record<string, unknown> | null> {
    try {
      const response = await client.get({ index: 'entries', id: entryId });
      return (response._source as Record<string, unknown> | undefined) ?? null;
    } catch (error) {
      if (errorStatus(error) === 404) {
        return null;
      }

      throw error;
    }
  }

  it('indexes published entries, applies lifecycle/tag changes and removes deleted entries', async () => {
    const [user] = await db
      .insert(users)
      .values({
        email: `search-sync-${randomUUID()}@example.com`,
        passwordHash: 'not-used',
        displayName: 'Search Sync',
        status: 'active',
        globalRole: 'admin',
        emailVerifiedAt: new Date(),
      })
      .returning();

    if (!user) {
      throw new Error('User was not created');
    }

    createdUserId = user.id;
    const actor = { id: user.id, globalRole: 'user' as const };
    const admin = { id: user.id, globalRole: 'admin' as const };
    const title = `Search Sync ${randomUUID()}`;
    const tagName = `sync-tag-${randomUUID().slice(0, 8)}`;
    const entry = await entriesService.create(
      actor,
      {
        type: 'article',
        title,
        description: 'Search sync description',
        bodyMd: 'Search sync body',
        language: 'typescript',
        tags: [tagName],
      } as CreateEntryDto,
      randomUUID(),
    );
    createdEntryIds.push(entry.id);
    createdTagIds.push(...entry.tags.map((tag) => tag.id));

    await entriesService.publish(actor, entry.id);

    const indexed = await waitFor(
      () => getIndexedDocument(entry.id),
      (document) => document?.title === title,
    );
    expect(indexed?.authorId).toBe(user.id);

    const createdEvents = await db
      .select({ eventType: outboxEvents.eventType })
      .from(outboxEvents)
      .where(eq(outboxEvents.aggregateId, entry.id));
    expect(createdEvents.map((event) => event.eventType)).toEqual(
      expect.arrayContaining(['entry.created', 'entry.published']),
    );

    const updatedTitle = `${title} updated`;
    await entriesService.update(actor, entry.id, { title: updatedTitle });
    await waitFor(
      () => getIndexedDocument(entry.id),
      (document) => document?.title === updatedTitle,
    );

    const renamedTag = `${tagName}-renamed`;
    await tagsService.rename(createdTagIds[0]!, { name: renamedTag }, user.id);
    await waitFor(
      () => getIndexedDocument(entry.id),
      (document) => String(document?.tagsText ?? '').includes(renamedTag),
    );

    // Unpublishing removes the document from the index; republishing restores it.
    await entriesService.unpublish(actor, entry.id);
    await waitFor(
      () => getIndexedDocument(entry.id),
      (document) => document === null,
    );
    await entriesService.publish(actor, entry.id);
    await waitFor(
      () => getIndexedDocument(entry.id),
      (document) => document?.title === updatedTitle,
    );

    await entriesService.getById(entry.id, null, 'view-sync-test-viewer');
    await waitFor(
      () => getIndexedDocument(entry.id),
      (document) => document?.viewsCount === 1,
    );

    // Hiding removes the document; unhiding brings it back.
    await entriesService.hide(admin, entry.id);
    await waitFor(
      () => getIndexedDocument(entry.id),
      (document) => document === null,
    );
    await entriesService.unhide(admin, entry.id);
    await waitFor(
      () => getIndexedDocument(entry.id),
      (document) => document?.title === updatedTitle,
    );

    await client.indices.refresh({ index: 'entries' });
    const searchResult = await client.search({
      index: 'entries',
      query: { match: { title: updatedTitle } },
    });
    expect(searchResult.hits.hits.some((hit) => hit._id === entry.id)).toBe(true);
    expect(await processor.getLagMs()).toBeGreaterThanOrEqual(0);

    await entriesService.remove(actor, entry.id);
    await waitFor(
      () => getIndexedDocument(entry.id),
      (document) => document === null,
    );

    const allEvents = await db
      .select({ eventType: outboxEvents.eventType })
      .from(outboxEvents)
      .where(eq(outboxEvents.aggregateId, entry.id));
    expect(allEvents.map((event) => event.eventType)).toEqual(
      expect.arrayContaining([
        'entry.created',
        'entry.published',
        'entry.updated',
        'entry.unpublished',
        'entry.hidden',
        'entry.unhidden',
        'entry.deleted',
      ]),
    );
  });

  it('recovers a processing event after the worker lease expires', async () => {
    const [event] = await db
      .insert(outboxEvents)
      .values({
        eventType: 'category.updated',
        aggregateType: 'category',
        aggregateId: 'stale-category',
        payload: {
          categoryId: 'stale-category',
          affectedEntryIds: [],
          version: Date.now(),
        },
        status: 'processing',
        attempts: 1,
        availableAt: new Date(),
        lockedUntil: new Date(Date.now() - 60_000),
      })
      .returning();

    if (!event) {
      throw new Error('Outbox event was not created');
    }

    createdOutboxEventIds.push(event.id);

    const [processed] = await waitFor(
      () => db.select().from(outboxEvents).where(eq(outboxEvents.id, event.id)),
      (rows) => rows[0]?.status === 'processed',
    );

    expect(processed).toMatchObject({
      status: 'processed',
      attempts: 2,
      lockedUntil: null,
    });
  });

  it('does not reclaim a processing event while its lease is still active', async () => {
    const [event] = await db
      .insert(outboxEvents)
      .values({
        eventType: 'category.updated',
        aggregateType: 'category',
        aggregateId: 'active-category',
        payload: {
          categoryId: 'active-category',
          affectedEntryIds: [],
          version: Date.now(),
        },
        status: 'processing',
        attempts: 1,
        availableAt: new Date(),
        lockedUntil: new Date(Date.now() + 60_000),
      })
      .returning();

    if (!event) {
      throw new Error('Outbox event was not created');
    }

    createdOutboxEventIds.push(event.id);
    await sleep(POLL_INTERVAL_MS * 3);

    const [unchanged] = await db.select().from(outboxEvents).where(eq(outboxEvents.id, event.id));
    expect(unchanged).toMatchObject({
      status: 'processing',
      attempts: 1,
    });
  });

  it('moves an exhausted outbox event to the dead-letter queue', async () => {
    const [event] = await db
      .insert(outboxEvents)
      .values({
        eventType: 'test.unsupported',
        aggregateType: 'test',
        aggregateId: randomUUID(),
        payload: { version: Date.now() },
        status: 'pending',
        attempts: 4,
        availableAt: new Date(),
      })
      .returning();

    if (!event) {
      throw new Error('Outbox event was not created');
    }

    createdOutboxEventIds.push(event.id);

    const [failed] = await waitFor(
      () => db.select().from(outboxEvents).where(eq(outboxEvents.id, event.id)),
      (rows) => rows[0]?.status === 'failed',
    );

    expect(failed?.lastError).toContain('Unsupported outbox event');
    expect(await processor.getLagMs()).toBeGreaterThanOrEqual(0);

    const jobs = await waitFor(
      () => deadLetterQueue.getJobs(['waiting', 'delayed', 'active', 'completed', 'failed']),
      (list) => list.some((job) => job.data.originalJobId === event.id),
    );
    expect(jobs.some((job) => job.data.originalJobId === event.id)).toBe(true);
  });
});
