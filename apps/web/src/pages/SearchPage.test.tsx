import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { SearchPage } from './SearchPage';

describe('SearchPage', () => {
  it('renders search heading, filters and loading state from the URL', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/search?q=rust&sort=viewsCount:desc']}>
        <SearchPage />
      </MemoryRouter>,
    );

    expect(html).toContain('Поиск: rust');
    expect(html).toContain('Фильтры поиска');
    expect(html).toContain('Ищем…');
    expect(html).toContain('Популярные');
  });
});
