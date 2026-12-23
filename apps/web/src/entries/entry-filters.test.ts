import { describe, expect, it } from 'vitest';

import {
  buildEntrySearchParams,
  countActiveEntryFilters,
  createDefaultEntryFilters,
  parseEntryFilters,
} from './entry-filters';

describe('entry filters URL state', () => {
  it('parses filters and legacy tag from URL', () => {
    const filters = parseEntryFilters(
      new URLSearchParams(
        'q=retry&categoryId=cat-1&tag=legacy&tagsMode=or&type=snippet&language=typescript&dateFrom=2026-01-01&isTemplate=false&sort=viewsCount:desc&page=3',
      ),
    );

    expect(filters).toMatchObject({
      q: 'retry',
      categoryId: 'cat-1',
      tags: ['legacy'],
      tagsMode: 'or',
      type: 'snippet',
      language: 'typescript',
      dateFrom: '2026-01-01',
      isTemplate: 'false',
      sort: 'viewsCount:desc',
    });
  });

  it('builds shareable query and resets page on filter apply', () => {
    const filters = createDefaultEntryFilters();
    filters.tags = ['alpha', 'beta'];
    filters.tagsMode = 'or';
    filters.authorId = 'author-1';
    filters.isTemplate = 'true';

    const params = buildEntrySearchParams(filters, 1);
    expect(params.get('tags')).toBe('alpha,beta');
    expect(params.get('tagsMode')).toBe('or');
    expect(params.get('authorId')).toBe('author-1');
    expect(params.get('isTemplate')).toBe('true');
    expect(params.get('page')).toBeNull();
    expect(countActiveEntryFilters(filters)).toBe(3);
  });

  it('uses defaults for unknown values', () => {
    const filters = parseEntryFilters(
      new URLSearchParams('tagsMode=xor&type=project&isTemplate=yes&sort=unknown:desc'),
    );

    expect(filters.tagsMode).toBe('and');
    expect(filters.type).toBe('');
    expect(filters.isTemplate).toBe('');
    expect(filters.sort).toBe('createdAt:desc');
  });
});
