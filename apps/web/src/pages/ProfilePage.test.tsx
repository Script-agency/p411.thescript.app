import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProfilePage } from './ProfilePage';

const authState = vi.hoisted(() => ({
  status: 'authenticated' as 'loading' | 'authenticated' | 'anonymous',
  user: {
    id: 'user-1',
    email: 'user@example.com',
    displayName: 'Тестовый Пользователь',
    avatarUrl: null as string | null,
    jobTitle: null,
    stack: null,
    theme: 'dark' as const,
    globalRole: 'user' as const,
    status: 'active' as const,
    emailVerifiedAt: '2026-12-01T10:00:00.000Z',
    lastLoginAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
}));

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    ...authState,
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

function renderPage(): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <ProfilePage />
    </MemoryRouter>,
  );
}

describe('ProfilePage accessibility', () => {
  beforeEach(() => {
    authState.status = 'authenticated';
    authState.user.avatarUrl = '/api/v1/avatars/user-1';
  });

  it('labels the avatar file input and links it to the hint', () => {
    const html = renderPage();

    expect(html).toContain('for="avatar-file"');
    expect(html).toContain('id="avatar-file"');
    expect(html).toContain('Файл аватара');
    expect(html).toContain('aria-describedby="avatar-file-hint"');
    expect(html).toContain('id="avatar-file-hint"');
    expect(html).toContain('alt="Аватар пользователя"');
  });

  it('shows a compact loading state while the session is checked', () => {
    authState.status = 'loading';
    const html = renderPage();

    expect(html).toContain('role="status"');
    expect(html).toContain('Проверяем сессию…');
  });

  it('shows an access state for anonymous users', () => {
    authState.status = 'anonymous';
    const html = renderPage();

    expect(html).toContain('Нужен вход');
    expect(html).toContain('Профиль доступен только после входа.');
  });
});
