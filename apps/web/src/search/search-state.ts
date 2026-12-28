import {
  countActiveEntryFilters,
  createDefaultEntryFilters,
  parseEntryFilters,
  type EntryFilters,
} from '../entries/entry-filters';

export const SEARCH_SORT_OPTIONS = [
  { value: 'relevance', label: 'Релевантность' },
  { value: 'publishedAt:desc', label: 'Сначала новые' },
  { value: 'publishedAt:asc', label: 'Сначала старые' },
  { value: 'viewsCount:desc', label: 'Популярные' },
  { value: 'viewsCount:asc', label: 'Менее популярные' },
  { value: 'createdAt:desc', label: 'По дате создания' },
  { value: 'updatedAt:desc', label: 'По обновлению' },
] as const;

export const DEFAULT_SEARCH_SORT = 'relevance';

const SEARCH_SORT_VALUES = new Set<string>(SEARCH_SORT_OPTIONS.map((item) => item.value));

export type SearchFilters = EntryFilters;

export function createDefaultSearchFilters(): SearchFilters {
  return {
    ...createDefaultEntryFilters(),
    sort: DEFAULT_SEARCH_SORT,
  };
}

export function parseSearchFilters(params: URLSearchParams): SearchFilters {
  const filters = parseEntryFilters(params);
  const sort = params.get('sort');

  filters.sort = sort && SEARCH_SORT_VALUES.has(sort) ? sort : DEFAULT_SEARCH_SORT;
  return filters;
}

export function buildSearchPageParams(
  filters: SearchFilters,
  page = 1,
  cursor?: string | null,
): URLSearchParams {
  const params = new URLSearchParams();

  if (filters.q) {
    params.set('q', filters.q);
  }

  if (filters.categoryId) {
    params.set('categoryId', filters.categoryId);
  }

  if (filters.tags.length > 0) {
    params.set('tags', filters.tags.join(','));
    params.set('tagsMode', filters.tagsMode);
  }

  if (filters.authorId) {
    params.set('authorId', filters.authorId);
  }

  if (filters.dateFrom) {
    params.set('dateFrom', filters.dateFrom);
  }

  if (filters.dateTo) {
    params.set('dateTo', filters.dateTo);
  }

  if (filters.type) {
    params.set('type', filters.type);
  }

  if (filters.language) {
    params.set('language', filters.language);
  }

  if (filters.isTemplate) {
    params.set('isTemplate', filters.isTemplate);
  }

  if (filters.sort !== DEFAULT_SEARCH_SORT) {
    params.set('sort', filters.sort);
  }

  if (page > 1) {
    params.set('page', String(page));
  }

  if (cursor) {
    params.set('cursor', cursor);
  }

  return params;
}

export function countActiveSearchFilters(filters: SearchFilters): number {
  return countActiveEntryFilters(filters);
}
