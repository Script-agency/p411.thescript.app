import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import type { EntrySummary } from '../api';
import { EntryCard } from './EntryCard';

const entry: EntrySummary = {
  id: 'entry-1',
  type: 'article',
  title: 'Карточка записи',
  description: 'Описание записи',
  authorId: 'author-1',
  author: {
    id: 'author-1',
    displayName: 'Анна Автор',
    avatarUrl: null,
    jobTitle: 'Backend-разработчик',
    stack: 'TypeScript, PostgreSQL',
  },
  categoryId: 'category-1',
  category: { id: 'category-1', name: 'Backend', slug: 'backend', sortOrder: 1 },
  roomId: null,
  status: 'published',
  language: 'TypeScript',
  isOfficialTemplate: true,
  viewsCount: 42,
  publishedAt: '2026-12-23T10:00:00.000Z',
  createdAt: '2026-12-22T10:00:00.000Z',
  updatedAt: '2026-12-23T10:00:00.000Z',
  deletedAt: null,
  restoreUntil: null,
  tags: [
    { id: 'tag-1', name: 'typescript', slug: 'typescript' },
    { id: 'tag-2', name: 'api', slug: 'api' },
  ],
};

describe('EntryCard', () => {
  it('renders metadata, author, template status and actions', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <EntryCard entry={entry}>
          <button type="button">Действие</button>
        </EntryCard>
      </MemoryRouter>,
    );

    expect(html).toContain('Карточка записи');
    expect(html).toContain('Описание записи');
    expect(html).toContain('Официальный шаблон');
    expect(html).toContain('Анна Автор');
    expect(html).toContain('Backend-разработчик');
    expect(html).toContain('TypeScript, PostgreSQL');
    expect(html).toContain('Backend');
    expect(html).toContain('Просмотров: 42');
    expect(html).toContain('typescript');
    expect(html).toContain('/entries?authorId=author-1');
    expect(html).toContain('/entries?categoryId=category-1');
    expect(html).toContain('/entries?tag=typescript');
    expect(html).toContain('Действие');
  });
});
