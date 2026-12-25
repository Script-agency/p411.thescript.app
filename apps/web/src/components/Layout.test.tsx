import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Layout } from './Layout';

const authState = vi.hoisted(() => ({
  status: 'anonymous' as 'loading' | 'authenticated' | 'anonymous',
  user: null as { id: string; displayName: string; globalRole: 'user' | 'admin' } | null,
}));

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    ...authState,
    login: vi.fn(),
    logout: vi.fn(),
    logoutAll: vi.fn(),
    clearSession: vi.fn(),
    updateUser: vi.fn(),
  }),
}));

vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({
    preference: 'dark',
    resolvedTheme: 'dark',
    setPreference: vi.fn(),
    saving: false,
    error: null,
  }),
}));

function renderLayout(path = '/'): string {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<p>Контент главной</p>} />
          <Route path="entries" element={<p>Контент записей</p>} />
          <Route path="admin/categories" element={<p>Контент админки</p>} />
          <Route path="*" element={<p>Контент страницы</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function findAnchor(html: string, href: string): string {
  const anchors = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];

  return anchors.find((anchor) => anchor.includes(`href="${href}"`)) ?? '';
}

function findElementByClass(html: string, tag: string, className: string): string {
  const elements = html.match(new RegExp(`<${tag}\\b[^>]*>`, 'g')) ?? [];

  return elements.find((element) => element.includes(`class="${className}"`)) ?? '';
}

describe('Layout', () => {
  beforeEach(() => {
    authState.status = 'anonymous';
    authState.user = null;
  });

  it('starts with a skip-link and renders header, nav, main and footer landmarks', () => {
    const html = renderLayout('/');

    expect(html.startsWith('<div class="page"><a class="skip-link"')).toBe(true);
    expect(html).toContain('href="#main-content"');
    expect(html).toContain('Перейти к основному содержимому');
    expect(html).toMatch(/<main[^>]*id="main-content"[^>]*tabindex="-1"/);
    expect(html).toMatch(/<main[^>]*id="main-content"[^>]*>.*Контент главной.*<\/main>/s);
    expect(html).toContain('<header class="topbar"');
    expect(html).toContain('<footer class="footer">');
    expect(html).toContain('id="primary-navigation"');
    expect(html).toContain('aria-label="Основная навигация"');
    expect(html).toContain('class="theme-control"');
    expect(html).toContain('id="theme-select"');
    expect(html).toContain('aria-label="Тема оформления"');

    const searchIndex = html.indexOf('class="global-search"');
    const themeIndex = html.indexOf('class="theme-control"');
    const navIndex = html.indexOf('id="primary-navigation"');
    expect(searchIndex).toBeGreaterThanOrEqual(0);
    expect(searchIndex).toBeLessThan(themeIndex);
    expect(themeIndex).toBeLessThan(navIndex);

    const skipIndex = html.indexOf('class="skip-link"');
    const headerIndex = html.indexOf('<header class="topbar"');
    const mainIndex = html.indexOf('id="main-content"');
    const footerIndex = html.indexOf('<footer class="footer"');

    expect(skipIndex).toBeGreaterThanOrEqual(0);
    expect(skipIndex).toBeLessThan(headerIndex);
    expect(headerIndex).toBeLessThan(mainIndex);
    expect(mainIndex).toBeLessThan(footerIndex);
  });

  it('renders a closed mobile menu toggle with accessible attributes and an icon', () => {
    const html = renderLayout('/');
    const toggle = findElementByClass(html, 'button', 'menu-toggle');
    const icon = html.match(/<svg[^>]*menu-toggle-icon[^>]*>/)?.[0] ?? '';
    const nav = findElementByClass(html, 'nav', 'nav');

    expect(toggle).toContain('type="button"');
    expect(toggle).toContain('aria-expanded="false"');
    expect(toggle).toContain('aria-controls="primary-navigation"');
    expect(toggle).toContain('aria-label="Открыть меню"');
    expect(icon).toContain('aria-hidden="true"');
    expect(icon).toContain('focusable="false"');
    expect(nav).toContain('id="primary-navigation"');
    expect(nav).not.toContain('nav--open');
    expect(html).not.toContain('nav--open');
  });

  it('renders the brand and guest navigation with an announced API status', () => {
    const html = renderLayout('/');
    const brand = findAnchor(html, '/');

    expect(brand).toContain('class="brand"');
    expect(brand).toContain('aria-label="Authority — на главную"');
    expect(findAnchor(html, '/entries')).toContain('Записи');
    expect(findAnchor(html, '/login')).toContain('Вход');
    expect(findAnchor(html, '/register')).toContain('Регистрация');
    expect(findAnchor(html, '/admin/users')).toBe('');
    expect(findAnchor(html, '/me')).toBe('');
    expect(html).toMatch(/<span[^>]*role="status"[^>]*aria-live="polite"[^>]*>/);
    expect(html).toContain('проверяем подключение');
  });

  it('renders all admin links, profile actions and active state for an administrator', () => {
    authState.status = 'authenticated';
    authState.user = { id: 'admin-1', displayName: 'Администратор', globalRole: 'admin' };

    const html = renderLayout('/admin/categories');

    for (const href of [
      '/admin/users',
      '/admin/categories',
      '/admin/tags',
      '/admin/audit',
      '/admin/settings',
    ]) {
      expect(findAnchor(html, href)).not.toBe('');
    }

    expect(findAnchor(html, '/me')).toContain('Администратор');
    expect(findAnchor(html, '/me/entries')).toContain('Мои записи');
    expect(html).toContain('Выйти');
    expect(html).toContain('Выйти везде');
    expect(findAnchor(html, '/login')).toBe('');
    expect(findAnchor(html, '/register')).toBe('');

    const activeLink = findAnchor(html, '/admin/categories');
    expect(activeLink).toContain('aria-current="page"');
    expect(activeLink).toContain('active');
    expect(findAnchor(html, '/entries')).not.toContain('aria-current');
  });

  it('shows the active entries link and hides admin links for a regular user', () => {
    authState.status = 'authenticated';
    authState.user = { id: 'user-1', displayName: 'Анна Автор', globalRole: 'user' };

    const html = renderLayout('/entries');

    const entriesLink = findAnchor(html, '/entries');
    expect(entriesLink).toContain('aria-current="page"');
    expect(entriesLink).toContain('active');
    expect(findAnchor(html, '/me')).toContain('Анна Автор');
    expect(findAnchor(html, '/me/entries')).toContain('Мои записи');
    expect(html).toContain('Выйти');
    expect(html).toContain('Выйти везде');
    expect(findAnchor(html, '/admin/users')).toBe('');
    expect(findAnchor(html, '/login')).toBe('');
    expect(findAnchor(html, '/register')).toBe('');
  });
});
