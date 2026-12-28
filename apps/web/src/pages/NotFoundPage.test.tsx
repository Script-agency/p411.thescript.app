import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { NotFoundPage } from './NotFoundPage';

describe('NotFoundPage', () => {
  it('renders a clear 404 state with navigation back to the knowledge base', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    );

    expect(html).toContain('Страница не найдена');
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/entries"');
  });
});
