import type { S3Client } from '@aws-sdk/client-s3';
import type { ConfigService } from '@nestjs/config';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import type { Database } from '../auth/auth.types';
import type { Env } from '../config/env.schema';
import type { OutboxService } from '../outbox/outbox.service';
import type { SettingsService } from '../settings/settings.service';
import { EntryPurgeService } from './entry-purge.service';

type Harness = {
  service: EntryPurgeService;
  select: ReturnType<typeof vi.fn>;
  where: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  conditions: SQL[];
  purgeEntry: ReturnType<typeof vi.spyOn>;
};

function createHarness(rows: Array<{ id: string }>): Harness {
  const conditions: SQL[] = [];
  const limitValues: number[] = [];
  const limit = vi.fn(async (value: number) => {
    limitValues.push(value);
    return rows;
  });
  const orderBy = vi.fn(() => ({ limit }));
  const where = vi.fn((condition: SQL) => {
    conditions.push(condition);
    return { orderBy };
  });
  const from = vi.fn(() => ({ where }));
  const select = vi.fn(() => ({ from }));
  const db = { select } as unknown as Database;
  const settings = {
    getSettings: vi.fn(async () => ({ limits: { restoreWindowDays: 30 } })),
  } as unknown as SettingsService;
  const service = new EntryPurgeService(
    db,
    {} as unknown as S3Client,
    {} as unknown as ConfigService<Env, true>,
    {} as unknown as OutboxService,
    {} as unknown as AuditService,
    settings,
    { warn: vi.fn(), info: vi.fn(), error: vi.fn() } as unknown as PinoLogger,
  );
  const purgeEntry = vi.spyOn(service, 'purgeEntry');

  return { service, select, where, limit, conditions, purgeEntry };
}

describe('EntryPurgeService.purgeExpired', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('selects deleted entries older than the configured restore window and purges them', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T12:00:00.000Z'));
    const harness = createHarness([{ id: 'entry-old' }, { id: 'entry-older' }]);
    harness.purgeEntry.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const purged = await harness.service.purgeExpired();

    expect(purged).toBe(1);
    expect(harness.purgeEntry).toHaveBeenNthCalledWith(1, 'entry-old', { actorId: null });
    expect(harness.purgeEntry).toHaveBeenNthCalledWith(2, 'entry-older', { actorId: null });
    expect(harness.limit).toHaveBeenCalledWith(100);

    const condition = harness.conditions[0] as SQL;
    const query = new PgDialect().sqlToQuery(condition);

    expect(query.sql).toContain('"entries"."status" =');
    expect(query.sql).toContain('"entries"."deleted_at" <');
    // 30 days before 2026-03-01T12:00:00.000Z is 2026-01-30T12:00:00.000Z.
    expect(query.params).toEqual(['deleted', '2026-01-30T12:00:00.000Z']);
  });

  it('honours a custom batch limit', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-01T12:00:00.000Z'));
    const harness = createHarness([]);

    await harness.service.purgeExpired(5);

    expect(harness.limit).toHaveBeenCalledWith(5);
    expect(harness.purgeEntry).not.toHaveBeenCalled();
  });

  it('does not touch the database for a non-positive limit', async () => {
    const harness = createHarness([{ id: 'entry-old' }]);

    expect(await harness.service.purgeExpired(0)).toBe(0);
    expect(harness.select).not.toHaveBeenCalled();
    expect(harness.purgeEntry).not.toHaveBeenCalled();
  });
});
