import type { Client } from '@elastic/elasticsearch';
import type Redis from 'ioredis';
import { describe, expect, it, vi } from 'vitest';

import type { Database } from '../auth/auth.types';
import type { Entry } from '../database/schema';
import type { SettingsService } from '../settings/settings.service';
import { SearchService } from './search.service';
import type { SearchQueryDto } from './dto/search.query';

type SearchInternals = {
  toEntrySummary(
    entry: Entry,
    tags: [],
    category: null,
    author: {
      id: string;
      displayName: string;
      avatarUrl: null;
      jobTitle: null;
      stack: null;
    },
  ): Promise<{ restoreUntil: Date | null }>;
};

describe('SearchService restoreUntil', () => {
  it('uses restoreWindowDays from platform settings instead of a hardcoded 30 days', async () => {
    const settings = {
      getSettings: vi.fn(async () => ({ limits: { restoreWindowDays: 7 } })),
    } as unknown as SettingsService;
    const service = new SearchService(
      {} as unknown as Database,
      {} as unknown as Client,
      {} as unknown as Redis,
      settings,
    );
    const deletedAt = new Date('2026-12-01T00:00:00.000Z');
    const entry = {
      id: 'entry-1',
      type: 'article',
      title: 'Deleted entry',
      description: 'Description',
      bodyMd: 'Body',
      authorId: 'author-1',
      categoryId: null,
      roomId: null,
      status: 'deleted',
      deletedFromStatus: 'published',
      language: null,
      isOfficialTemplate: false,
      viewsCount: 0,
      publishedAt: deletedAt,
      createdAt: deletedAt,
      updatedAt: deletedAt,
      deletedAt,
      idempotencyKey: null,
      idempotencyRequestHash: null,
    } as Entry;

    const summary = await (service as unknown as SearchInternals).toEntrySummary(entry, [], null, {
      id: 'author-1',
      displayName: 'Author',
      avatarUrl: null,
      jobTitle: null,
      stack: null,
    });

    expect(summary.restoreUntil).toEqual(new Date('2026-12-08T00:00:00.000Z'));
    expect(settings.getSettings).toHaveBeenCalledTimes(1);
  });

  it('rejects offset pagination beyond the Elasticsearch result window', async () => {
    const service = new SearchService(
      {} as unknown as Database,
      {} as unknown as Client,
      {} as unknown as Redis,
      { getSettings: vi.fn() } as unknown as SettingsService,
    );

    await expect(
      service.search({
        page: 101,
        limit: 100,
        sort: 'relevance',
      } as SearchQueryDto),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'SEARCH_RESULT_WINDOW_EXCEEDED' }),
    });
  });
});
