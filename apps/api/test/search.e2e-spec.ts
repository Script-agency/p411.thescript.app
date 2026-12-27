import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Client } from '@elastic/elasticsearch';
import { inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type Redis from 'ioredis';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { Env } from '../src/config/env.schema';
import {
  categories,
  entries,
  entryTags,
  tags,
  users,
  type DatabaseSchema,
} from '../src/database/schema';
import {
  ELASTICSEARCH_CLIENT,
  DRIZZLE,
  REDIS_CLIENT,
} from '../src/infrastructure/infrastructure.tokens';
import { ENTRY_INDEX_ALIAS } from '../src/search/entry-index.definition';
import { POPULAR_QUERIES_KEY, type SearchResponse } from '../src/search/search.service';
import type { SearchSuggestResponse } from '../src/search/search-suggestion.service';

const runSearchTests =
  process.env.RUN_SEARCH_TESTS === '1' && Boolean(process.env.ELASTICSEARCH_URL);

type IndexedDocument = {
  id: string;
  type: string;
  status: string;
  roomId: string | null;
  authorId: string;
  categoryId: string | null;
  language: string | null;
  isOfficialTemplate: boolean;
  title: string;
  description: string;
  bodyMd: string;
  code: string;
  tags: string[];
  tagsText: string;
  viewsCount: number;
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
  suggest: Array<{ input: string; weight?: number }>;
  suggest_ngram: string;
};

describe.skipIf(!runSearchTests)('Search API (e2e)', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  let client: Client;
  let redis: Redis;
  const indexedIds: string[] = [];
  const createdEntryIds: string[] = [];
  const createdTagIds: string[] = [];
  let createdUserId = '';
  let parentCategoryId = '';
  let childCategoryId = '';
  let sharedTagSlug = '';
  let otherTagSlug = '';
  let exactTitleId = '';
  let titleMatchId = '';
  let tagsMatchId = '';
  let descriptionMatchId = '';
  let bodyMatchId = '';
  let queryText = '';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useLogger(false);

    const config = app.get<ConfigService<Env, true>>(ConfigService);
    configureApp(app, config);
    await app.init();

    db = app.get(DRIZZLE);
    client = app.get(ELASTICSEARCH_CLIENT);
    redis = app.get(REDIS_CLIENT);
    // App startup runs SearchIndexService.onApplicationBootstrap, so the index
    // and alias already exist here without an explicit ensure call.

    const suffix = randomUUID().slice(0, 8);
    const [user] = await db
      .insert(users)
      .values({
        email: `search-api-${suffix}@example.com`,
        passwordHash: 'not-used',
        displayName: 'Search API Test',
        status: 'active',
        emailVerifiedAt: new Date(),
      })
      .returning();

    if (!user) {
      throw new Error('User was not created');
    }

    createdUserId = user.id;

    const [parentCategory] = await db
      .insert(categories)
      .values({
        name: `Search Parent ${suffix}`,
        slug: `search-parent-${suffix}`,
        createdBy: user.id,
      })
      .returning();
    const [childCategory] = await db
      .insert(categories)
      .values({
        name: `Search Child ${suffix}`,
        slug: `search-child-${suffix}`,
        parentId: parentCategory?.id,
        createdBy: user.id,
      })
      .returning();

    if (!parentCategory || !childCategory) {
      throw new Error('Categories were not created');
    }

    parentCategoryId = parentCategory.id;
    childCategoryId = childCategory.id;

    const [sharedTag, otherTag] = await db
      .insert(tags)
      .values([
        { name: `Search Shared ${suffix}`, slug: `search-shared-${suffix}` },
        { name: `Search Other ${suffix}`, slug: `search-other-${suffix}` },
      ])
      .returning();

    if (!sharedTag || !otherTag) {
      throw new Error('Tags were not created');
    }

    sharedTagSlug = sharedTag.slug;
    otherTagSlug = otherTag.slug;
    createdTagIds.push(sharedTag.id, otherTag.id);
    queryText = `Rust ownership ${suffix}`;
    const now = new Date('2026-12-20T10:00:00.000Z');

    const entryRows = await db
      .insert(entries)
      .values([
        {
          type: 'article',
          title: queryText,
          description: 'Description',
          bodyMd: 'Body',
          authorId: user.id,
          categoryId: parentCategoryId,
          status: 'published',
          language: 'typescript',
          isOfficialTemplate: false,
          viewsCount: 5,
          publishedAt: now,
          createdAt: now,
          updatedAt: now,
        },
        {
          type: 'article',
          title: `${queryText} notes`,
          description: 'Description',
          bodyMd: 'Body',
          authorId: user.id,
          categoryId: childCategoryId,
          status: 'published',
          language: 'typescript',
          isOfficialTemplate: false,
          viewsCount: 4,
          publishedAt: new Date('2026-12-21T10:00:00.000Z'),
          createdAt: new Date('2026-12-21T10:00:00.000Z'),
          updatedAt: new Date('2026-12-21T10:00:00.000Z'),
        },
        {
          type: 'article',
          title: 'Guide',
          description: 'Description',
          bodyMd: 'Body',
          authorId: user.id,
          categoryId: childCategoryId,
          status: 'published',
          language: 'typescript',
          isOfficialTemplate: false,
          viewsCount: 3,
          publishedAt: new Date('2026-12-22T10:00:00.000Z'),
          createdAt: new Date('2026-12-22T10:00:00.000Z'),
          updatedAt: new Date('2026-12-22T10:00:00.000Z'),
        },
        {
          type: 'article',
          title: 'Guide',
          description: queryText,
          bodyMd: 'Body',
          authorId: user.id,
          categoryId: childCategoryId,
          status: 'published',
          language: 'typescript',
          isOfficialTemplate: false,
          viewsCount: 2,
          publishedAt: new Date('2026-12-23T10:00:00.000Z'),
          createdAt: new Date('2026-12-23T10:00:00.000Z'),
          updatedAt: new Date('2026-12-23T10:00:00.000Z'),
        },
        {
          type: 'article',
          title: 'Guide',
          description: 'Description',
          bodyMd: queryText,
          authorId: user.id,
          categoryId: childCategoryId,
          status: 'published',
          language: 'typescript',
          isOfficialTemplate: false,
          viewsCount: 1,
          publishedAt: new Date('2026-12-24T10:00:00.000Z'),
          createdAt: new Date('2026-12-24T10:00:00.000Z'),
          updatedAt: new Date('2026-12-24T10:00:00.000Z'),
        },
      ])
      .returning();

    if (entryRows.length !== 5) {
      throw new Error('Entries were not created');
    }

    createdEntryIds.push(...entryRows.map((entry) => entry.id));
    exactTitleId = entryRows[0]!.id;
    titleMatchId = entryRows[1]!.id;
    tagsMatchId = entryRows[2]!.id;
    descriptionMatchId = entryRows[3]!.id;
    bodyMatchId = entryRows[4]!.id;

    await db.insert(entryTags).values([
      { entryId: exactTitleId, tagId: sharedTag.id },
      { entryId: titleMatchId, tagId: sharedTag.id },
      { entryId: exactTitleId, tagId: otherTag.id },
    ]);

    const tagText = [sharedTag.name, otherTag.name].join(' ');
    const documents: IndexedDocument[] = [
      {
        id: exactTitleId,
        type: 'article',
        status: 'published',
        roomId: null,
        authorId: user.id,
        categoryId: parentCategoryId,
        language: 'typescript',
        isOfficialTemplate: false,
        title: queryText,
        description: 'Description',
        bodyMd: 'Body',
        code: 'Body',
        tags: [sharedTagSlug, otherTagSlug],
        tagsText: tagText,
        viewsCount: 5,
        publishedAt: now.toISOString(),
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        suggest: [{ input: queryText, weight: 10 }],
        suggest_ngram: queryText,
      },
      {
        id: titleMatchId,
        type: 'article',
        status: 'published',
        roomId: null,
        authorId: user.id,
        categoryId: childCategoryId,
        language: 'typescript',
        isOfficialTemplate: false,
        title: `${queryText} notes`,
        description: 'Description',
        bodyMd: 'Body',
        code: 'Body',
        tags: [sharedTagSlug],
        tagsText: sharedTag.name,
        viewsCount: 4,
        publishedAt: '2026-12-21T10:00:00.000Z',
        createdAt: '2026-12-21T10:00:00.000Z',
        updatedAt: '2026-12-21T10:00:00.000Z',
        suggest: [{ input: `${queryText} notes`, weight: 10 }],
        suggest_ngram: `${queryText} notes`,
      },
      {
        id: tagsMatchId,
        type: 'article',
        status: 'published',
        roomId: null,
        authorId: user.id,
        categoryId: childCategoryId,
        language: 'typescript',
        isOfficialTemplate: false,
        title: 'Guide',
        description: 'Description',
        bodyMd: 'Body',
        code: 'Body',
        tags: [],
        tagsText: queryText,
        viewsCount: 3,
        publishedAt: '2026-12-22T10:00:00.000Z',
        createdAt: '2026-12-22T10:00:00.000Z',
        updatedAt: '2026-12-22T10:00:00.000Z',
        suggest: [{ input: 'Guide', weight: 10 }],
        suggest_ngram: 'Guide',
      },
      {
        id: descriptionMatchId,
        type: 'article',
        status: 'published',
        roomId: null,
        authorId: user.id,
        categoryId: childCategoryId,
        language: 'typescript',
        isOfficialTemplate: false,
        title: 'Guide',
        description: queryText,
        bodyMd: 'Body',
        code: 'Body',
        tags: [],
        tagsText: 'tag',
        viewsCount: 2,
        publishedAt: '2026-12-23T10:00:00.000Z',
        createdAt: '2026-12-23T10:00:00.000Z',
        updatedAt: '2026-12-23T10:00:00.000Z',
        suggest: [{ input: 'Guide', weight: 10 }],
        suggest_ngram: 'Guide',
      },
      {
        id: bodyMatchId,
        type: 'article',
        status: 'published',
        roomId: null,
        authorId: user.id,
        categoryId: childCategoryId,
        language: 'typescript',
        isOfficialTemplate: false,
        title: 'Guide',
        description: 'Description',
        bodyMd: queryText,
        code: queryText,
        tags: [],
        tagsText: 'tag',
        viewsCount: 1,
        publishedAt: '2026-12-24T10:00:00.000Z',
        createdAt: '2026-12-24T10:00:00.000Z',
        updatedAt: '2026-12-24T10:00:00.000Z',
        suggest: [{ input: 'Guide', weight: 10 }],
        suggest_ngram: 'Guide',
      },
    ];

    const restrictedDocuments: IndexedDocument[] = ['draft', 'hidden', 'deleted'].map((status) => ({
      id: randomUUID(),
      type: 'article',
      status,
      roomId: null,
      authorId: user.id,
      categoryId: parentCategoryId,
      language: 'typescript',
      isOfficialTemplate: false,
      title: 'Secret access',
      description: 'Secret access',
      bodyMd: 'Secret access',
      code: 'Secret access',
      tags: [],
      tagsText: 'Secret access',
      viewsCount: 100,
      publishedAt: now.toISOString(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      suggest: [{ input: 'Secret access', weight: 10 }],
      suggest_ngram: 'Secret access',
    }));
    restrictedDocuments.push({
      id: randomUUID(),
      type: 'article',
      status: 'published',
      roomId: randomUUID(),
      authorId: user.id,
      categoryId: parentCategoryId,
      language: 'typescript',
      isOfficialTemplate: false,
      title: 'Secret access',
      description: 'Secret access',
      bodyMd: 'Secret access',
      code: 'Secret access',
      tags: [],
      tagsText: 'Secret access',
      viewsCount: 100,
      publishedAt: now.toISOString(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      suggest: [{ input: 'Secret access', weight: 10 }],
      suggest_ngram: 'Secret access',
    });

    for (const document of [...documents, ...restrictedDocuments]) {
      await client.index({
        index: ENTRY_INDEX_ALIAS,
        id: document.id,
        document,
      });
      indexedIds.push(document.id);
    }

    await client.indices.refresh({ index: ENTRY_INDEX_ALIAS });
  });

  afterAll(async () => {
    for (const id of indexedIds) {
      try {
        await client.delete({ index: ENTRY_INDEX_ALIAS, id });
      } catch {
        // The document may already be absent.
      }
    }

    if (createdEntryIds.length > 0) {
      await db.delete(entryTags).where(inArray(entryTags.entryId, createdEntryIds));
      await db.delete(entries).where(inArray(entries.id, createdEntryIds));
    }

    if (createdTagIds.length > 0) {
      await db.delete(tags).where(inArray(tags.id, createdTagIds));
    }

    if (childCategoryId) {
      await db.delete(categories).where(inArray(categories.id, [childCategoryId]));
    }

    if (parentCategoryId) {
      await db.delete(categories).where(inArray(categories.id, [parentCategoryId]));
    }

    if (createdUserId) {
      await db.delete(users).where(inArray(users.id, [createdUserId]));
    }

    if (queryText) {
      await redis?.zrem(POPULAR_QUERIES_KEY, queryText.toLowerCase()).catch(() => undefined);
    }

    await app?.close();
  });

  async function search(params: Record<string, string | number>): Promise<SearchResponse> {
    const response = await request(app.getHttpServer()).get('/api/v1/search').query(params);

    expect(response.status).toBe(200);
    return response.body as SearchResponse;
  }

  async function suggest(params: Record<string, string | number>): Promise<SearchSuggestResponse> {
    const response = await request(app.getHttpServer()).get('/api/v1/search/suggest').query(params);

    expect(response.status).toBe(200);
    return response.body as SearchSuggestResponse;
  }

  it('ranks exact/title/tags/description/body matches and enforces access filters', async () => {
    const result = await search({ q: queryText, sort: 'relevance', limit: 10 });

    expect(result.items.map((item) => item.id).slice(0, 5)).toEqual([
      exactTitleId,
      titleMatchId,
      tagsMatchId,
      descriptionMatchId,
      bodyMatchId,
    ]);
    expect(result.items[0]).toMatchObject({
      title: queryText,
      author: { id: createdUserId, displayName: 'Search API Test' },
      category: { id: parentCategoryId, name: expect.stringContaining('Search Parent') },
    });
    expect(result.items[0]?.highlights).toBeDefined();
    expect(result.items[0]?.snippet.length).toBeGreaterThan(0);

    const restricted = await search({ q: 'Secret access', limit: 10 });
    expect(restricted.items).toHaveLength(0);
    expect(restricted.pagination.total).toBe(0);

    const parent = await search({ categoryId: parentCategoryId, limit: 10 });
    expect(parent.pagination.total).toBe(5);
    expect(parent.items.some((item) => item.id === exactTitleId)).toBe(true);

    const child = await search({ categoryId: childCategoryId, limit: 10 });
    expect(child.pagination.total).toBe(4);
    expect(child.items.every((item) => item.id !== exactTitleId)).toBe(true);
  });

  it('returns entry, tag and popular-query suggestions with rights and deduplication', async () => {
    await search({ q: queryText, limit: 1 });
    const entrySuggestions = await suggest({ q: queryText, limit: 10 });
    const entryItems = entrySuggestions.items.filter((item) => item.type === 'entry');

    expect(entryItems.map((item) => item.value)).toEqual(
      expect.arrayContaining([exactTitleId, titleMatchId]),
    );
    expect(new Set(entryItems.map((item) => item.value)).size).toBe(entryItems.length);
    expect(entryItems.every((item) => item.target === `/entries/${item.value}`)).toBe(true);

    const tagSuggestions = await suggest({ q: 'Search', limit: 10 });
    const tagItems = tagSuggestions.items.filter((item) => item.type === 'tag');
    expect(tagItems.map((item) => item.value)).toEqual(
      expect.arrayContaining([sharedTagSlug, otherTagSlug]),
    );
    expect(
      tagItems.every((item) => item.target === `/entries?tags=${encodeURIComponent(item.value)}`),
    ).toBe(true);

    const secret = await suggest({ q: 'Secret access', limit: 10 });
    expect(secret.items.filter((item) => item.type === 'entry')).toHaveLength(0);

    expect((await suggest({ q: 'R', limit: 10 })).items).toEqual([]);
    expect((await suggest({ limit: 10 })).items).toEqual([]);

    const popular = await suggest({ q: queryText, limit: 10 });
    expect(
      popular.items.some(
        (item) =>
          item.type === 'query' &&
          item.value === queryText.toLowerCase() &&
          item.target === `/search?q=${encodeURIComponent(queryText.toLowerCase())}`,
      ),
    ).toBe(true);
  });

  it('serves cached suggestions within 300 ms p95', async () => {
    await suggest({ q: 'Search', limit: 10 });

    const durations: number[] = [];

    for (let index = 0; index < 20; index += 1) {
      const startedAt = performance.now();
      await suggest({ q: 'Search', limit: 10 });
      durations.push(performance.now() - startedAt);
    }

    durations.sort((left, right) => left - right);
    const p95 = durations[Math.min(durations.length - 1, Math.ceil(durations.length * 0.95) - 1)];

    expect(p95).toBeLessThan(300);
  });

  it('applies tag filters, sorts, pagination and cursors', async () => {
    const tagAnd = await search({
      categoryId: parentCategoryId,
      tags: `${sharedTagSlug},${otherTagSlug}`,
      tagsMode: 'and',
      limit: 10,
    });
    expect(tagAnd.items.map((item) => item.id)).toEqual([exactTitleId]);

    const tagOr = await search({
      categoryId: parentCategoryId,
      tags: `${sharedTagSlug},${otherTagSlug}`,
      tagsMode: 'or',
      limit: 10,
    });
    expect(tagOr.items.map((item) => item.id)).toEqual(
      expect.arrayContaining([exactTitleId, titleMatchId]),
    );

    const popular = await search({
      categoryId: parentCategoryId,
      sort: 'viewsCount:desc',
      limit: 10,
    });
    expect(popular.items.map((item) => item.viewsCount)).toEqual([5, 4, 3, 2, 1]);

    const dated = await search({
      categoryId: parentCategoryId,
      sort: 'publishedAt:asc',
      limit: 10,
    });
    expect(dated.items.map((item) => item.id)).toEqual([
      exactTitleId,
      titleMatchId,
      tagsMatchId,
      descriptionMatchId,
      bodyMatchId,
    ]);

    const firstPage = await search({
      categoryId: parentCategoryId,
      sort: 'viewsCount:desc',
      page: 1,
      limit: 2,
    });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.pagination.total).toBe(5);
    expect(firstPage.pagination.totalPages).toBe(3);
    expect(firstPage.pagination.nextCursor).toEqual(expect.any(String));

    const cursor = firstPage.pagination.nextCursor ?? '';
    const secondPage = await search({
      categoryId: parentCategoryId,
      sort: 'viewsCount:desc',
      limit: 2,
      cursor,
    });
    expect(secondPage.items).toHaveLength(2);
    expect(secondPage.items.map((item) => item.id)).toEqual([tagsMatchId, descriptionMatchId]);
  });

  it('returns an empty structure and rejects invalid input', async () => {
    const empty = await search({ q: `no-such-${randomUUID()}`, limit: 5 });
    expect(empty.items).toEqual([]);
    expect(empty.pagination).toMatchObject({
      total: 0,
      totalPages: 0,
      nextCursor: null,
    });

    const invalidSort = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ sort: 'title:asc' });
    expect(invalidSort.status).toBe(400);

    const invalidCursor = await request(app.getHttpServer())
      .get('/api/v1/search')
      .query({ cursor: 'not-a-cursor' });
    expect(invalidCursor.status).toBe(400);

    const dslInjection = await search({
      q: '{"query":{"match_all":{}}}',
      limit: 5,
    });
    expect(dslInjection.items).toEqual([]);

    const sqlInjection = await search({ q: "' OR 1=1 --", limit: 5 });
    expect(sqlInjection.items).toEqual([]);
  });
});
