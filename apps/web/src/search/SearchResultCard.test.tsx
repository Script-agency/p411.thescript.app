import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import type { SearchResultItem } from '../api';
import { SearchResultCard } from './SearchResultCard';

const item: SearchResultItem = {
  id: 'entry-1',
  type: 'article',
  title: 'Rust ownership',
  description: 'Description',
  authorId: 'author-1',
  author: {
    id: 'author-1',
    displayName: 'Search Author',
    avatarUrl: null,
    jobTitle: 'Engineer',
    stack: 'TypeScript',
  },
  categoryId: null,
  category: null,
  roomId: null,
  status: 'published',
  language: 'rust',
  isOfficialTemplate: false,
  viewsCount: 7,
  publishedAt: '2026-12-20T10:00:00.000Z',
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
  deletedAt: null,
  restoreUntil: null,
  tags: [{ id: 'tag-1', name: 'Rust', slug: 'rust' }],
  score: 1.5,
  snippet: 'Text with <mark>ownership</mark>',
  highlights: { title: ['<mark>Rust</mark> ownership'] },
};

describe('SearchResultCard', () => {
  it('renders metadata, title and highlighted snippet', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SearchResultCard item={item} />
      </MemoryRouter>,
    );

    expect(html).toContain('<mark>Rust</mark> ownership');
    expect(html).toContain('<mark>ownership</mark>');
    expect(html).toContain('Search Author');
    expect(html).toContain('Просмотров: 7');
    expect(html).toContain('/entries/entry-1');
    expect(html).toContain('/search?tags=rust');
  });
});
