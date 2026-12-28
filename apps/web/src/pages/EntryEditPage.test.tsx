import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { EntryEditPage } from './EntryEditPage';

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'author-1',
      displayName: 'Author',
      globalRole: 'user',
    },
    status: 'authenticated',
  }),
}));

vi.mock('../api', () => ({
  ApiError: class ApiError extends Error {
    status = 0;
  },
  fetchEntry: vi.fn(),
  publishEntry: vi.fn(),
  updateEntry: vi.fn(),
}));

describe('EntryEditPage', () => {
  it('shows loading instead of an error while the entry is being fetched', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/entries/entry-1/edit']}>
        <Routes>
          <Route path="/entries/:id/edit" element={<EntryEditPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(html).toContain('Загружаем запись…');
    expect(html).not.toContain('Запись недоступна');
  });
});
