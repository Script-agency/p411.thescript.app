import type { CategoryNode, EntryType } from '../api';

export type EntryFilters = {
  q: string;
  categoryId: string;
  tags: string[];
  tagsMode: 'and' | 'or';
  authorId: string;
  dateFrom: string;
  dateTo: string;
  type: EntryType | '';
  language: string;
  isTemplate: '' | 'true' | 'false';
  sort: string;
};

export const ENTRY_FILTER_SORTS = [
  'createdAt:desc',
  'createdAt:asc',
  'updatedAt:desc',
  'publishedAt:desc',
  'viewsCount:desc',
  'viewsCount:asc',
] as const;

export const DEFAULT_ENTRY_SORT = 'createdAt:desc';

export const ENTRY_FILTER_LANGUAGES = [
  'typescript',
  'javascript',
  'python',
  'java',
  'csharp',
  'cpp',
  'go',
  'php',
  'ruby',
  'rust',
  'kotlin',
  'swift',
  'sql',
  'bash',
  'powershell',
  'yaml',
  'json',
  'html',
  'css',
  'dockerfile',
];

export function createDefaultEntryFilters(): EntryFilters {
  return {
    q: '',
    categoryId: '',
    tags: [],
    tagsMode: 'and',
    authorId: '',
    dateFrom: '',
    dateTo: '',
    type: '',
    language: '',
    isTemplate: '',
    sort: DEFAULT_ENTRY_SORT,
  };
}

export function parseEntryFilters(params: URLSearchParams): EntryFilters {
  const filters = createDefaultEntryFilters();
  filters.q = params.get('q')?.trim() ?? '';
  filters.categoryId = params.get('categoryId')?.trim() ?? '';
  filters.tags = (params.get('tags') ?? params.get('tag') ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  filters.tagsMode = params.get('tagsMode') === 'or' ? 'or' : 'and';
  filters.authorId = params.get('authorId')?.trim() ?? '';
  filters.dateFrom = params.get('dateFrom')?.trim() ?? '';
  filters.dateTo = params.get('dateTo')?.trim() ?? '';
  const type = params.get('type');
  filters.type = type === 'article' || type === 'snippet' ? type : '';
  filters.language = params.get('language')?.trim() ?? '';
  const isTemplate = params.get('isTemplate');
  filters.isTemplate = isTemplate === 'true' || isTemplate === 'false' ? isTemplate : '';
  const sort = params.get('sort');
  filters.sort = ENTRY_FILTER_SORTS.includes(sort as (typeof ENTRY_FILTER_SORTS)[number])
    ? (sort as string)
    : DEFAULT_ENTRY_SORT;

  return filters;
}

export function buildEntrySearchParams(filters: EntryFilters, page = 1): URLSearchParams {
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

  if (filters.sort !== DEFAULT_ENTRY_SORT) {
    params.set('sort', filters.sort);
  }

  if (page > 1) {
    params.set('page', String(page));
  }

  return params;
}

export function countActiveEntryFilters(filters: EntryFilters): number {
  let count = 0;

  if (filters.q) count += 1;
  if (filters.categoryId) count += 1;
  if (filters.tags.length > 0) count += 1;
  if (filters.authorId) count += 1;
  if (filters.dateFrom) count += 1;
  if (filters.dateTo) count += 1;
  if (filters.type) count += 1;
  if (filters.language) count += 1;
  if (filters.isTemplate) count += 1;

  return count;
}

export function flattenCategories(
  categories: CategoryNode[],
  depth = 0,
): Array<{ node: CategoryNode; depth: number }> {
  return categories.flatMap((node) => [
    { node, depth },
    ...flattenCategories(node.children, depth + 1),
  ]);
}

export function normalizeFilterTag(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '-');
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value.trim(),
  );
}
