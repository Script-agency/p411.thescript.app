import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminCategoriesPage } from './AdminCategoriesPage';

const authState = vi.hoisted(() => ({
  status: 'authenticated' as 'loading' | 'authenticated' | 'anonymous',
  user: null as { id: string; globalRole: 'user' | 'admin' } | null,
}));

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => authState,
}));

function renderPage(): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <AdminCategoriesPage />
    </MemoryRouter>,
  );
}

describe('AdminCategoriesPage', () => {
  beforeEach(() => {
    authState.status = 'authenticated';
    authState.user = { id: 'admin-1', globalRole: 'admin' };
  });

  it('renders the categories workspace for an administrator', () => {
    const html = renderPage();

    expect(html).toContain('Категории');
    expect(html).toContain('Дерево категорий');
    expect(html).toContain('Новая корневая');
    expect(html).toContain('Новая корневая категория');
    expect(html).toContain('Корневая категория');
    expect(html).toContain('Порядок сортировки');
    expect(html).toContain('Загружаем категории');
  });

  it('asks guests to sign in', () => {
    authState.status = 'anonymous';
    authState.user = null;

    const html = renderPage();

    expect(html).toContain('Нужен вход');
    expect(html).not.toContain('Дерево категорий');
  });

  it('forbids non-administrators', () => {
    authState.user = { id: 'user-1', globalRole: 'user' };

    const html = renderPage();

    expect(html).toContain('Доступ запрещён');
    expect(html).not.toContain('Дерево категорий');
  });

  it('shows the session check while auth is loading', () => {
    authState.status = 'loading';
    authState.user = null;

    const html = renderPage();

    expect(html).toContain('Проверяем сессию');
  });
});
