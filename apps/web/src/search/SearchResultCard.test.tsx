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

function renderCard(candidate: SearchResultItem): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <SearchResultCard item={candidate} />
    </MemoryRouter>,
  );
}

describe('SearchResultCard', () => {
  it('renders metadata, title and highlighted snippet', () => {
    const html = renderCard(item);

    expect(html).toContain('<mark>Rust</mark> ownership');
    expect(html).toContain('<mark>ownership</mark>');
    expect(html).toContain('Search Author');
    expect(html).toContain('Просмотров: 7');
    expect(html).toContain('/entries/entry-1');
    expect(html).toContain('/search?tags=rust');
  });

  it('escapes raw title and snippet when there is no query highlight', () => {
    const html = renderCard({
      ...item,
      title: '<img src=x onerror="alert(1)"><script>alert(1)</script>',
      snippet: '<script>alert("xss")</script><img src=x onerror=alert(1)>',
      highlights: {},
    });

    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  });

  it('renders only mark tags and keeps encoded HTML from Elasticsearch as text', () => {
    const html = renderCard({
      ...item,
      highlights: {
        title: ['&lt;img src=x onerror=alert(1)&gt; <mark>Rust</mark>'],
      },
      snippet: '&lt;script&gt;alert(1)&lt;/script&gt; and <mark>ownership</mark>',
    });

    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; <mark>Rust</mark>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; and <mark>ownership</mark>');
  });

  it('does not execute raw markup inside fallback fields even if it looks like highlight tags', () => {
    const html = renderCard({
      ...item,
      title: '<mark onmouseover="alert(1)">Rust</mark>',
      snippet: 'Description',
      highlights: {},
    });

    expect(html).not.toContain('<mark onmouseover');
    expect(html).toContain('&lt;mark onmouseover=&quot;alert(1)&quot;&gt;Rust&lt;/mark&gt;');
  });
});
