import { describe, expect, it } from 'vitest';

import {
  buildSearchPageParams,
  countActiveSearchFilters,
  createDefaultSearchFilters,
  parseSearchFilters,
} from './search-state';

describe('search state', () => {
  it('uses relevance as the default sort and reads filters from the URL', () => {
    const defaults = createDefaultSearchFilters();
    expect(defaults.sort).toBe('relevance');

    const filters = parseSearchFilters(
      new URLSearchParams('q=rust&tags=ownership,memory&tagsMode=or&page=3'),
    );

    expect(filters.q).toBe('rust');
    expect(filters.tags).toEqual(['ownership', 'memory']);
    expect(filters.tagsMode).toBe('or');
    expect(filters.sort).toBe('relevance');
  });

  it('builds a shareable query without the default sort', () => {
    const filters = parseSearchFilters(
      new URLSearchParams('q=rust&categoryId=cat&tags=ownership&type=article'),
    );
    const params = buildSearchPageParams(filters, 2);

    expect(params.get('q')).toBe('rust');
    expect(params.get('categoryId')).toBe('cat');
    expect(params.get('tags')).toBe('ownership');
    expect(params.get('type')).toBe('article');
    expect(params.get('page')).toBe('2');
    expect(params.get('cursor')).toBeNull();
    expect(buildSearchPageParams(filters, 3, 'next-cursor').get('cursor')).toBe('next-cursor');
    expect(params.get('sort')).toBeNull();
    expect(countActiveSearchFilters(filters)).toBe(4);
  });

  it('falls back to relevance for an unknown sort', () => {
    const filters = parseSearchFilters(new URLSearchParams('sort=unknown'));
    expect(filters.sort).toBe('relevance');
  });
});
