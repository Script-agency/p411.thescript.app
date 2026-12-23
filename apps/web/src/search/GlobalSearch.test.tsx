import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { GlobalSearch } from './GlobalSearch';

describe('GlobalSearch', () => {
  it('renders the header search form and restores the query from the URL', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/search?q=rust']}>
        <GlobalSearch />
      </MemoryRouter>,
    );

    expect(html).toContain('Поиск по базе знаний');
    expect(html).toContain('role="search"');
    expect(html).toContain('value="rust"');
    expect(html).toContain('aria-controls="global-search-suggestions"');
  });
});
