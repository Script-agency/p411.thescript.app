import { Inject, Injectable } from '@nestjs/common';
import type { Client } from '@elastic/elasticsearch';
import { and, asc, eq, ilike, inArray, isNull, or } from 'drizzle-orm';
import type Redis from 'ioredis';

import type { Database } from '../auth/auth.types';
import { entries, tags } from '../database/schema';
import { slugifyTag } from '../entries/entries.utils';
import {
  DRIZZLE,
  ELASTICSEARCH_CLIENT,
  REDIS_CLIENT,
} from '../infrastructure/infrastructure.tokens';
import type { SuggestQueryDto } from './dto/suggest.query';
import { ENTRY_INDEX_ALIAS } from './entry-index.definition';
import {
  POPULAR_QUERIES_KEY,
  SEARCH_SUGGEST_CACHE_PREFIX,
  SEARCH_SUGGEST_VERSION_KEY,
} from './search.service';

export type SearchSuggestionType = 'entry' | 'tag' | 'query';

export type SearchSuggestion = {
  type: SearchSuggestionType;
  value: string;
  label: string;
  target: string;
};

export type SearchSuggestResponse = {
  items: SearchSuggestion[];
};

type CompletionResponse = {
  suggest?: Record<string, Array<{ options?: Array<{ _id?: string }> }>>;
};

const CACHE_TTL_SECONDS = 30;
const POPULAR_QUERY_SCAN_LIMIT = 200;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function allocateLimits(limit: number): {
  entryLimit: number;
  tagLimit: number;
  queryLimit: number;
} {
  const queryLimit = limit >= 3 ? Math.max(1, Math.floor(limit * 0.2)) : 0;
  const remaining = Math.max(0, limit - queryLimit);
  const entryLimit = remaining > 1 ? Math.max(1, Math.floor(remaining * 0.7)) : remaining;
  const tagLimit = Math.max(0, remaining - entryLimit);

  return { entryLimit, tagLimit, queryLimit };
}

@Injectable()
export class SearchSuggestionService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(ELASTICSEARCH_CLIENT) private readonly client: Client,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async getSuggestions(query: SuggestQueryDto): Promise<SearchSuggestResponse> {
    const q = query.q?.trim().toLowerCase() ?? '';

    if (q.length < 2) {
      return { items: [] };
    }

    const version = await this.getCacheVersion();
    const cacheKey = `${SEARCH_SUGGEST_CACHE_PREFIX}v${version}:${query.limit}:${encodeURIComponent(q)}`;
    const cached = await this.redis.get(cacheKey).catch(() => null);

    if (cached) {
      try {
        return JSON.parse(cached) as SearchSuggestResponse;
      } catch {
        // Ignore a corrupt cache entry and rebuild it.
      }
    }

    const result = await this.buildSuggestions(q, query.limit);

    await this.redis
      .set(cacheKey, JSON.stringify(result), 'EX', CACHE_TTL_SECONDS)
      .catch(() => undefined);

    return result;
  }

  private async getCacheVersion(): Promise<string> {
    try {
      const version = await this.redis.get(SEARCH_SUGGEST_VERSION_KEY);

      return version && /^\d+$/.test(version) ? version : '0';
    } catch {
      return '0';
    }
  }

  private async buildSuggestions(q: string, limit: number): Promise<SearchSuggestResponse> {
    const { entryLimit, tagLimit, queryLimit } = allocateLimits(limit);
    const [entryIds, tagRows, popularQueries] = await Promise.all([
      this.getEntryIds(q, entryLimit),
      this.getTagRows(q, tagLimit),
      this.getPopularQueries(q, queryLimit),
    ]);
    const visibleEntries = await this.loadVisibleEntries(entryIds);
    const items: SearchSuggestion[] = [];
    const seen = new Set<string>();
    const push = (item: SearchSuggestion): void => {
      const key = `${item.type}:${item.value}`;

      if (!seen.has(key)) {
        seen.add(key);
        items.push(item);
      }
    };

    for (const entry of visibleEntries) {
      push({
        type: 'entry',
        value: entry.id,
        label: entry.title,
        target: `/entries/${entry.id}`,
      });
    }

    for (const tag of tagRows) {
      push({
        type: 'tag',
        value: tag.slug,
        label: tag.name,
        target: `/entries?tags=${encodeURIComponent(tag.slug)}`,
      });
    }

    for (const popularQuery of popularQueries) {
      push({
        type: 'query',
        value: popularQuery,
        label: popularQuery,
        target: `/search?q=${encodeURIComponent(popularQuery)}`,
      });
    }

    return { items: items.slice(0, limit) };
  }

  private async getEntryIds(q: string, limit: number): Promise<string[]> {
    if (limit <= 0) {
      return [];
    }

    const [completion, edge] = await Promise.all([
      this.client.search({
        index: ENTRY_INDEX_ALIAS,
        _source: false,
        suggest: {
          entry_suggest: {
            prefix: q,
            completion: {
              field: 'suggest',
              size: limit,
              skip_duplicates: true,
            },
          },
        },
      }),
      this.client.search({
        index: ENTRY_INDEX_ALIAS,
        _source: false,
        size: limit,
        query: {
          bool: {
            filter: [
              { term: { status: 'published' } },
              { bool: { must_not: [{ exists: { field: 'roomId' } }] } },
            ],
            must: [
              {
                match: {
                  suggest_ngram: {
                    query: q,
                    operator: 'and',
                  },
                },
              },
            ],
          },
        },
      }),
    ]);
    const completionResponse = completion.suggest as CompletionResponse['suggest'];
    const completionIds = (completionResponse?.entry_suggest?.[0]?.options ?? [])
      .map((option) => option._id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    const edgeIds = edge.hits.hits
      .map((hit) => hit._id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    const seen = new Set<string>();
    const result: string[] = [];

    for (const id of [...completionIds, ...edgeIds]) {
      if (!seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }

    return result.slice(0, limit);
  }

  private async loadVisibleEntries(
    entryIds: string[],
  ): Promise<Array<{ id: string; title: string }>> {
    if (entryIds.length === 0) {
      return [];
    }

    const rows = await this.db
      .select({ id: entries.id, title: entries.title })
      .from(entries)
      .where(
        and(
          inArray(entries.id, entryIds),
          eq(entries.status, 'published'),
          isNull(entries.roomId),
          isNull(entries.deletedAt),
        ),
      );
    const byId = new Map(rows.map((row) => [row.id, row]));

    return entryIds
      .map((id) => byId.get(id))
      .filter((row): row is { id: string; title: string } => Boolean(row));
  }

  private async getTagRows(
    q: string,
    limit: number,
  ): Promise<Array<{ id: string; name: string; slug: string }>> {
    if (limit <= 0) {
      return [];
    }

    const namePrefix = `${escapeLike(q)}%`;
    const slugPrefix = `${escapeLike(slugifyTag(q))}%`;

    return this.db
      .select({ id: tags.id, name: tags.name, slug: tags.slug })
      .from(tags)
      .where(or(ilike(tags.name, namePrefix), ilike(tags.slug, slugPrefix)))
      .orderBy(asc(tags.name))
      .limit(limit);
  }

  private async getPopularQueries(q: string, limit: number): Promise<string[]> {
    if (limit <= 0) {
      return [];
    }

    const queries = await this.redis
      .zrevrange(POPULAR_QUERIES_KEY, 0, POPULAR_QUERY_SCAN_LIMIT - 1)
      .catch(() => []);

    return queries.filter((query) => query.toLowerCase().startsWith(q)).slice(0, limit);
  }
}
