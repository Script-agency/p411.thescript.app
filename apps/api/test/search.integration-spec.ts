import { randomUUID } from 'node:crypto';

import { Client } from '@elastic/elasticsearch';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ENTRY_INDEX_ALIAS,
  ENTRY_INDEX_MAPPINGS,
  ENTRY_INDEX_NAME,
  ENTRY_INDEX_SETTINGS,
  ENTRY_INDEX_TEMPLATE_NAME,
} from '../src/search/entry-index.definition';
import { SearchIndexService } from '../src/search/search-index.service';

const runSearchTests =
  process.env.RUN_SEARCH_TESTS === '1' && Boolean(process.env.ELASTICSEARCH_URL);

describe.skipIf(!runSearchTests)('Search index integration', () => {
  const client = new Client({
    node: process.env.ELASTICSEARCH_URL ?? 'http://localhost:9200',
    maxRetries: 0,
    requestTimeout: 10_000,
  });
  const testIndex = `entries_search_test_${randomUUID().replace(/-/g, '')}`;

  beforeAll(async () => {
    await new SearchIndexService(client).ensureIndex();
    await client.indices.create({
      index: testIndex,
      settings: ENTRY_INDEX_SETTINGS,
      mappings: ENTRY_INDEX_MAPPINGS,
    });
  });

  afterAll(async () => {
    try {
      await client.indices.delete({ index: testIndex });
    } catch {
      // The test index may already be absent.
    }

    await client.close();
  });

  async function analyze(analyzer: string, text: string): Promise<string[]> {
    const response = await client.indices.analyze({
      index: testIndex,
      analyzer,
      text,
    });

    return (response.tokens ?? []).map((token) => token.token);
  }

  it('creates a template, versioned index and alias', async () => {
    const templateExists = await client.indices.existsIndexTemplate({
      name: ENTRY_INDEX_TEMPLATE_NAME,
    });
    const aliasExists = await client.indices.existsAlias({ name: ENTRY_INDEX_ALIAS });
    const indexExists = await client.indices.exists({ index: ENTRY_INDEX_NAME });

    expect(templateExists).toBe(true);
    expect(aliasExists).toBe(true);
    expect(indexExists).toBe(true);
  });

  it('stems Russian and English words', async () => {
    const russian = await analyze('text_ru_en', 'Программисты программировали программы');
    const english = await analyze('text_ru_en', 'Developers developed developing');

    expect(russian.some((token) => token.startsWith('программ'))).toBe(true);
    expect(english.some((token) => token.startsWith('develop'))).toBe(true);
  });

  it('splits camelCase, snake_case and kebab-case identifiers', async () => {
    const tokens = await analyze('code_identifier', 'getUserName user_profile_id user-profile-id');

    expect(tokens).toEqual(expect.arrayContaining(['get', 'user', 'name', 'profile', 'id']));
  });

  it('splits file paths into hierarchy tokens', async () => {
    const tokens = await analyze('path_analyzer', '/src/components/UserProfile.tsx');

    expect(tokens).toEqual(
      expect.arrayContaining(['/src', '/src/components', '/src/components/userprofile.tsx']),
    );
  });

  it('finds documents by words, identifiers, paths and suggestions', async () => {
    await client.index({
      index: testIndex,
      id: 'doc-1',
      refresh: true,
      document: {
        id: 'doc-1',
        type: 'article',
        status: 'published',
        roomId: null,
        authorId: 'author-1',
        categoryId: 'category-1',
        language: 'typescript',
        isOfficialTemplate: false,
        title: 'Программирование на TypeScript',
        description: 'English developer guide',
        bodyMd: 'Практическое программирование и примеры кода.',
        code: 'const userName = getUserName();',
        tags: ['typescript'],
        tagsText: 'typescript',
        fileNames: '/src/components/UserProfile.tsx',
        fileContent: 'developer guide',
        createdAt: '2026-12-24T00:00:00.000Z',
        updatedAt: '2026-12-24T00:00:00.000Z',
        publishedAt: '2026-12-24T00:00:00.000Z',
        viewsCount: 1,
        suggest: [{ input: ['Программирование', 'programming'], weight: 10 }],
        suggest_ngram: 'Программирование programming',
      },
    });

    const titleSearch = await client.search({
      index: testIndex,
      query: { match: { title: 'программирование' } },
    });
    const codeSearch = await client.search({
      index: testIndex,
      query: { match: { code: 'getUserName' } },
    });
    const pathSearch = await client.search({
      index: testIndex,
      query: { term: { fileNames: '/src/components' } },
    });
    const ngramSearch = await client.search({
      index: testIndex,
      query: { match: { suggest_ngram: 'prog' } },
    });

    expect(titleSearch.hits.hits).toHaveLength(1);
    expect(codeSearch.hits.hits).toHaveLength(1);
    expect(pathSearch.hits.hits).toHaveLength(1);
    expect(ngramSearch.hits.hits).toHaveLength(1);
  });
});
