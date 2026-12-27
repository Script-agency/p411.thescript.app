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
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="global-search-suggestions"');
    expect(html).toContain('id="global-search-suggestions"');
    expect(html).toContain('role="listbox"');
    expect(html).toContain('hidden=""');
    expect(html).not.toContain('aria-activedescendant');
  });
});
