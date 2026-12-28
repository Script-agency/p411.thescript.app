import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { Client, estypes } from '@elastic/elasticsearch';
import { asc, eq, inArray } from 'drizzle-orm';
import type Redis from 'ioredis';

import type { Database } from '../auth/auth.types';
import {
  categories,
  entries,
  entryTags,
  tags,
  users,
  type Category,
  type Entry,
  type Tag,
  type User,
} from '../database/schema';
import type { EntrySummaryResponse } from '../entries/entries.service';
import { slugifyTag } from '../entries/entries.utils';
import {
  DRIZZLE,
  ELASTICSEARCH_CLIENT,
  REDIS_CLIENT,
} from '../infrastructure/infrastructure.tokens';
import { SettingsService } from '../settings/settings.service';
import type { SearchQueryDto } from './dto/search.query';
import { ENTRY_INDEX_ALIAS } from './entry-index.definition';

const SEARCH_REDIS_NAMESPACE = process.env.NODE_ENV === 'test' ? 'authority-test' : 'authority';
const MAX_RESULT_WINDOW = 10_000;

export const POPULAR_QUERIES_KEY = `${SEARCH_REDIS_NAMESPACE}:search:popular-queries`;
export const SEARCH_SUGGEST_CACHE_PREFIX = `${SEARCH_REDIS_NAMESPACE}:search:suggest:`;
export const SEARCH_SUGGEST_VERSION_KEY = `${SEARCH_REDIS_NAMESPACE}:search:suggest-version`;

export type SearchHighlight = Record<string, string[]>;

export type SearchResultItem = EntrySummaryResponse & {
  score: number | null;
  snippet: string;
  highlights: SearchHighlight;
};

export type SearchResponse = {
  items: SearchResultItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    nextCursor: string | null;
  };
};

type DecodedCursor = {
  s: string;
  v: estypes.SortResults;
};

function parseDateBoundary(value: string, endOfDay: boolean): Date {
  const date = new Date(value);

  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setUTCHours(23, 59, 59, 999);
  }

  return date;
}

function excerpt(value: string, maxLength = 200): string {
  const normalized = value.replace(/\s+/g, ' ').trim();

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

function invalidCursor(): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_SEARCH_CURSOR',
    detail: 'Search cursor is invalid or does not match the selected sort',
  });
}

@Injectable()
export class SearchService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(ELASTICSEARCH_CLIENT) private readonly client: Client,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly settings: SettingsService,
  ) {}

  async search(query: SearchQueryDto): Promise<SearchResponse> {
    const q = query.q?.trim() ?? '';
    const filters = await this.buildFilters(query);
    const should = this.buildShould(q);
    const bool: estypes.QueryDslBoolQuery = {
      filter: filters,
      must: q
        ? [
            {
              multi_match: {
                query: q,
                fields: [
                  'title^15',
                  'tagsText^10',
                  'description^6',
                  'bodyMd^3',
                  'code',
                  'fileNames.text^2',
                  'fileContent',
                ],
                type: 'best_fields',
                operator: 'and',
                fuzziness: 'AUTO',
              },
            },
          ]
        : undefined,
      should,
      minimum_should_match: should.length > 0 ? 0 : undefined,
    };
    const sort = this.buildSort(query.sort);
    const cursor = query.cursor ? this.decodeCursor(query.cursor, query.sort) : null;
    const offset = cursor ? 0 : (query.page - 1) * query.limit;

    if (!cursor && offset + query.limit > MAX_RESULT_WINDOW) {
      throw new BadRequestException({
        code: 'SEARCH_RESULT_WINDOW_EXCEEDED',
        detail: `Offset pagination is limited to ${MAX_RESULT_WINDOW} results; use cursor pagination`,
      });
    }

    const request: estypes.SearchRequest = {
      index: ENTRY_INDEX_ALIAS,
      query: { bool },
      sort,
      size: query.limit,
      from: cursor ? undefined : offset,
      search_after: cursor ?? undefined,
      track_total_hits: true,
      _source: false,
      highlight: q
        ? {
            pre_tags: ['<mark>'],
            post_tags: ['</mark>'],
            encoder: 'html',
            fields: {
              title: {},
              description: { fragment_size: 160, number_of_fragments: 1 },
              bodyMd: { fragment_size: 220, number_of_fragments: 1 },
              code: { fragment_size: 220, number_of_fragments: 1 },
              tagsText: { fragment_size: 160, number_of_fragments: 1 },
            },
          }
        : undefined,
    };

    const response = await this.client.search(request);
    const total =
      typeof response.hits.total === 'number'
        ? response.hits.total
        : (response.hits.total?.value ?? 0);
    const hitIds = response.hits.hits
      .map((hit) => hit._id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    const metadata = await this.loadMetadata(hitIds);
    const items: SearchResultItem[] = [];

    for (const hit of response.hits.hits) {
      const entry = hit._id ? metadata.entries.get(hit._id) : undefined;

      if (!entry || entry.status !== 'published' || entry.deletedAt || entry.roomId) {
        continue;
      }

      const highlights = this.normalizeHighlights(hit.highlight);
      const snippet =
        highlights.bodyMd?.[0] ??
        highlights.description?.[0] ??
        highlights.code?.[0] ??
        highlights.title?.[0] ??
        excerpt(entry.description || entry.bodyMd);

      const summary = await this.toEntrySummary(
        entry,
        metadata.tags.get(entry.id) ?? [],
        metadata.categories.get(entry.categoryId ?? '') ?? null,
        metadata.authors.get(entry.authorId) ?? this.unknownAuthor(entry.authorId),
      );

      items.push({
        ...summary,
        score: typeof hit._score === 'number' ? hit._score : null,
        snippet,
        highlights,
      });
    }

    const lastHit = response.hits.hits.at(-1);
    const hasMore = cursor
      ? response.hits.hits.length === query.limit
      : query.page * query.limit < total;
    const nextCursor =
      hasMore && lastHit?.sort ? this.encodeCursor({ s: query.sort, v: lastHit.sort }) : null;

    if (q.length >= 2 && total > 0) {
      await this.recordPopularQuery(q);
    }

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
        nextCursor,
      },
    };
  }

  private async buildFilters(query: SearchQueryDto): Promise<estypes.QueryDslQueryContainer[]> {
    const filters: estypes.QueryDslQueryContainer[] = [
      { term: { status: 'published' } },
      {
        bool: {
          must_not: [{ exists: { field: 'roomId' } }],
        },
      },
    ];

    if (query.type) {
      filters.push({ term: { type: query.type } });
    }

    if (query.categoryId) {
      const categoryIds = await this.getCategoryIdsIncludingDescendants(query.categoryId);
      filters.push({ terms: { categoryId: categoryIds } });
    }

    if (query.authorId) {
      filters.push({ term: { authorId: query.authorId } });
    }

    if (query.language) {
      filters.push({ term: { language: query.language } });
    }

    if (query.isTemplate !== undefined) {
      filters.push({ term: { isOfficialTemplate: query.isTemplate } });
    }

    if (query.roomId) {
      filters.push({ term: { roomId: query.roomId } });
    }

    const rawTags = (query.tags ?? (query.tag ? [query.tag] : []))
      .map((tag) => tag.trim())
      .filter(Boolean);
    const tagSlugs = [...new Set(rawTags.map((tag) => slugifyTag(tag)).filter(Boolean))];

    if (tagSlugs.length > 0) {
      if (query.tagsMode === 'or') {
        filters.push({ terms: { tags: tagSlugs } });
      } else {
        for (const slug of tagSlugs) {
          filters.push({ term: { tags: slug } });
        }
      }
    }

    if (query.dateFrom || query.dateTo) {
      const range: estypes.QueryDslRangeQuery = {};

      if (query.dateFrom) {
        range.gte = parseDateBoundary(query.dateFrom, false).toISOString();
      }

      if (query.dateTo) {
        range.lte = parseDateBoundary(query.dateTo, true).toISOString();
      }

      if (query.dateFrom && query.dateTo) {
        const dateFrom = parseDateBoundary(query.dateFrom, false);
        const dateTo = parseDateBoundary(query.dateTo, true);

        if (dateFrom > dateTo) {
          throw new BadRequestException({
            code: 'INVALID_DATE_RANGE',
            detail: 'dateFrom must be earlier than or equal to dateTo',
          });
        }
      }

      filters.push({ range: { createdAt: range } });
    }

    return filters;
  }

  private buildShould(q: string): estypes.QueryDslQueryContainer[] {
    if (!q) {
      return [];
    }

    return [
      { term: { 'title.keyword': { value: q, boost: 40 } } },
      { match_phrase: { title: { query: q, boost: 20 } } },
      { term: { tags: { value: q.toLowerCase(), boost: 10 } } },
    ];
  }

  private buildSort(sortParam: string): estypes.Sort {
    if (sortParam === 'relevance') {
      return [
        { _score: { order: 'desc' } },
        { publishedAt: { order: 'desc', missing: '_last' } },
        { id: { order: 'asc' } },
      ];
    }

    const [field, order] = sortParam.split(':') as [
      'createdAt' | 'updatedAt' | 'publishedAt' | 'viewsCount',
      'asc' | 'desc',
    ];

    return [{ [field]: { order, missing: '_last' } }, { id: { order: 'asc' } }] as estypes.Sort;
  }

  private async getCategoryIdsIncludingDescendants(categoryId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: categories.id, parentId: categories.parentId })
      .from(categories);
    const childrenByParent = new Map<string, string[]>();

    for (const row of rows) {
      if (!row.parentId) {
        continue;
      }

      const children = childrenByParent.get(row.parentId) ?? [];
      children.push(row.id);
      childrenByParent.set(row.parentId, children);
    }

    const result = new Set<string>([categoryId]);
    const queue = [categoryId];

    while (queue.length > 0) {
      const current = queue.shift()!;

      for (const child of childrenByParent.get(current) ?? []) {
        if (!result.has(child)) {
          result.add(child);
          queue.push(child);
        }
      }
    }

    return [...result];
  }

  private decodeCursor(cursor: string, sort: string): estypes.SortResults {
    let decoded: unknown;

    try {
      const raw = Buffer.from(cursor, 'base64url').toString('utf8');
      decoded = JSON.parse(raw);
    } catch {
      throw invalidCursor();
    }

    if (typeof decoded !== 'object' || decoded === null || !('s' in decoded) || !('v' in decoded)) {
      throw invalidCursor();
    }

    const candidate = decoded as { s?: unknown; v?: unknown };

    if (
      candidate.s !== sort ||
      !Array.isArray(candidate.v) ||
      !candidate.v.every(
        (value) =>
          value === null ||
          typeof value === 'string' ||
          typeof value === 'number' ||
          typeof value === 'boolean',
      )
    ) {
      throw invalidCursor();
    }

    return candidate.v as estypes.SortResults;
  }

  private encodeCursor(cursor: DecodedCursor): string {
    return Buffer.from(JSON.stringify(cursor)).toString('base64url');
  }

  private normalizeHighlights(highlight: Record<string, string[]> | undefined): SearchHighlight {
    if (!highlight) {
      return {};
    }

    const result: SearchHighlight = {};

    for (const [field, fragments] of Object.entries(highlight)) {
      if (fragments.length > 0) {
        result[field] = fragments;
      }
    }

    return result;
  }

  private async loadMetadata(entryIds: string[]): Promise<{
    entries: Map<string, Entry>;
    tags: Map<string, Tag[]>;
    categories: Map<string, Pick<Category, 'id' | 'name' | 'slug' | 'sortOrder'>>;
    authors: Map<string, Pick<User, 'id' | 'displayName' | 'avatarUrl' | 'jobTitle' | 'stack'>>;
  }> {
    if (entryIds.length === 0) {
      return {
        entries: new Map(),
        tags: new Map(),
        categories: new Map(),
        authors: new Map(),
      };
    }

    const entryRows = await this.db.select().from(entries).where(inArray(entries.id, entryIds));
    const tagRows = await this.db
      .select({
        entryId: entryTags.entryId,
        id: tags.id,
        name: tags.name,
        slug: tags.slug,
        createdAt: tags.createdAt,
      })
      .from(entryTags)
      .innerJoin(tags, eq(tags.id, entryTags.tagId))
      .where(inArray(entryTags.entryId, entryIds))
      .orderBy(asc(tags.name));
    const categoryIds = [
      ...new Set(
        entryRows
          .map((entry) => entry.categoryId)
          .filter((categoryId): categoryId is string => categoryId !== null),
      ),
    ];
    const authorIds = [...new Set(entryRows.map((entry) => entry.authorId))];
    const [categoryRows, authorRows] = await Promise.all([
      categoryIds.length > 0
        ? this.db
            .select({
              id: categories.id,
              name: categories.name,
              slug: categories.slug,
              sortOrder: categories.sortOrder,
            })
            .from(categories)
            .where(inArray(categories.id, categoryIds))
        : Promise.resolve([]),
      authorIds.length > 0
        ? this.db
            .select({
              id: users.id,
              displayName: users.displayName,
              avatarUrl: users.avatarUrl,
              jobTitle: users.jobTitle,
              stack: users.stack,
            })
            .from(users)
            .where(inArray(users.id, authorIds))
        : Promise.resolve([]),
    ]);
    const tagsByEntry = new Map<string, Tag[]>();

    for (const row of tagRows) {
      const entryTagList = tagsByEntry.get(row.entryId) ?? [];
      entryTagList.push({
        id: row.id,
        name: row.name,
        slug: row.slug,
        createdAt: row.createdAt,
      });
      tagsByEntry.set(row.entryId, entryTagList);
    }

    return {
      entries: new Map(entryRows.map((entry) => [entry.id, entry])),
      tags: tagsByEntry,
      categories: new Map(categoryRows.map((category) => [category.id, category])),
      authors: new Map(authorRows.map((author) => [author.id, author])),
    };
  }

  private async toEntrySummary(
    entry: Entry,
    entryTagsForEntry: Tag[],
    category: Pick<Category, 'id' | 'name' | 'slug' | 'sortOrder'> | null,
    author: Pick<User, 'id' | 'displayName' | 'avatarUrl' | 'jobTitle' | 'stack'>,
  ): Promise<EntrySummaryResponse> {
    let restoreUntil: Date | null = null;

    if (entry.deletedAt) {
      const { limits } = await this.settings.getSettings();
      restoreUntil = new Date(entry.deletedAt.getTime() + limits.restoreWindowDays * 86_400_000);
    }

    return {
      id: entry.id,
      type: entry.type,
      title: entry.title,
      description: entry.description,
      authorId: entry.authorId,
      author,
      categoryId: entry.categoryId,
      category,
      roomId: entry.roomId,
      status: entry.status,
      language: entry.language,
      isOfficialTemplate: entry.isOfficialTemplate,
      viewsCount: entry.viewsCount,
      publishedAt: entry.publishedAt,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      deletedAt: entry.deletedAt,
      restoreUntil,
      tags: entryTagsForEntry.map((tag) => ({
        id: tag.id,
        name: tag.name,
        slug: tag.slug,
      })),
    };
  }

  private unknownAuthor(
    authorId: string,
  ): Pick<User, 'id' | 'displayName' | 'avatarUrl' | 'jobTitle' | 'stack'> {
    return {
      id: authorId,
      displayName: 'Неизвестный автор',
      avatarUrl: null,
      jobTitle: null,
      stack: null,
    };
  }

  private async recordPopularQuery(q: string): Promise<void> {
    const normalized = q.trim().toLowerCase();

    if (normalized.length < 2) {
      return;
    }

    try {
      await this.redis.zincrby(POPULAR_QUERIES_KEY, 1, normalized);
      await this.redis.zremrangebyrank(POPULAR_QUERIES_KEY, 0, -501);
      await this.redis.expire(POPULAR_QUERIES_KEY, 30 * 24 * 60 * 60);
    } catch {
      // Popular query statistics are best-effort and must not fail search.
    }
  }
}
