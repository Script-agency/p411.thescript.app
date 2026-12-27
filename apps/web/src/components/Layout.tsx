import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { APP_NAME } from '@authority/shared';

import { apiBaseUrl } from '../api';
import { useAuth } from '../auth/AuthContext';
import { GlobalSearch } from '../search/GlobalSearch';
import { ThemeSelect } from './ThemeSelect';

type ApiState = 'checking' | 'online' | 'offline';

const API_STATUS_LABELS: Record<ApiState, string> = {
  checking: 'проверяем подключение',
  online: 'API доступен',
  offline: 'API недоступен',
};

function routeTitle(pathname: string): string {
  if (pathname === '/') return 'Главная';
  if (pathname === '/login') return 'Вход';
  if (pathname === '/register') return 'Регистрация';
  if (pathname === '/verify-email') return 'Подтверждение email';
  if (pathname === '/forgot-password') return 'Восстановление пароля';
  if (pathname === '/reset-password') return 'Сброс пароля';
  if (pathname === '/me') return 'Профиль и настройки';
  if (pathname === '/me/entries') return 'Мои записи';
  if (pathname === '/search') return 'Поиск';
  if (pathname === '/entries/new') return 'Создание записи';
  if (/^\/entries\/[^/]+\/edit$/.test(pathname)) return 'Редактирование записи';
  if (/^\/entries\/[^/]+$/.test(pathname)) return 'Запись';
  if (pathname === '/entries') return 'Записи';
  if (pathname === '/admin/users') return 'Пользователи — администрирование';
  if (pathname === '/admin/categories') return 'Категории — администрирование';
  if (pathname === '/admin/tags') return 'Теги — администрирование';
  if (pathname === '/admin/audit') return 'Журнал аудита — администрирование';
  if (pathname === '/admin/settings') return 'Настройки платформы — администрирование';
  return 'Страница не найдена';
}

function MenuToggleIcon({ open }: { open: boolean }) {
  return (
    <svg
      className="menu-toggle-icon"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      focusable="false"
    >
      {open ? (
        <path
          d="M6 6l12 12M18 6L6 18"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      ) : (
        <path
          d="M4 7h16M4 12h16M4 17h16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

function Topbar({ apiState }: { apiState: ApiState }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, status: authStatus, logout, logoutAll } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const desktopQuery = window.matchMedia('(min-width: 901px)');

    function handleViewportChange(event: MediaQueryListEvent): void {
      if (event.matches) {
        setMenuOpen(false);
      }
    }

    desktopQuery.addEventListener('change', handleViewportChange);

    return () => desktopQuery.removeEventListener('change', handleViewportChange);
  }, []);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') {
        return;
      }

      event.preventDefault();
      setMenuOpen(false);
      toggleRef.current?.focus();
    }

    function handlePointerDown(event: PointerEvent): void {
      const target = event.target;

      if (target instanceof Node && headerRef.current && !headerRef.current.contains(target)) {
        setMenuOpen(false);
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [menuOpen]);

  async function handleLogout(allDevices: boolean): Promise<void> {
    try {
      if (allDevices) {
        await logoutAll();
      } else {
        await logout();
      }

      navigate('/');
    } catch {
      // The session state stays unchanged if the server cannot revoke it.
    }
  }

  function handleNavClick(event: ReactMouseEvent<HTMLElement>): void {
    const target = event.target;

    if (target instanceof Element && target.closest('a, button')) {
      setMenuOpen(false);
    }
  }

  return (
    <header className="topbar" ref={headerRef} onSubmitCapture={() => setMenuOpen(false)}>
      <Link
        className="brand"
        to="/"
        aria-label={`${APP_NAME} — на главную`}
        tabIndex={0}
        onClick={() => setMenuOpen(false)}
      >
        <span className="brand-mark">A</span>
        <span>{APP_NAME}</span>
      </Link>

      <button
        ref={toggleRef}
        className="menu-toggle"
        type="button"
        aria-expanded={menuOpen}
        aria-controls="primary-navigation"
        aria-label={menuOpen ? 'Закрыть меню' : 'Открыть меню'}
        onClick={() => setMenuOpen((value) => !value)}
      >
        <MenuToggleIcon open={menuOpen} />
      </button>

      <GlobalSearch key={location.pathname === '/search' ? location.search : 'global-search'} />

      <ThemeSelect />

      <nav
        id="primary-navigation"
        aria-label="Основная навигация"
        className={`nav${menuOpen ? ' nav--open' : ''}`}
        onClick={handleNavClick}
      >
        <NavLink to="/entries" end tabIndex={0}>
          Записи
        </NavLink>
        {authStatus === 'authenticated' && user?.globalRole === 'admin' ? (
          <>
            <NavLink to="/admin/users" tabIndex={0}>
              Админка
            </NavLink>
            <NavLink to="/admin/categories" tabIndex={0}>
              Категории
            </NavLink>
            <NavLink to="/admin/tags" tabIndex={0}>
              Теги
            </NavLink>
            <NavLink to="/admin/audit" tabIndex={0}>
              Аудит
            </NavLink>
            <NavLink to="/admin/settings" tabIndex={0}>
              Настройки
            </NavLink>
          </>
        ) : null}
        {authStatus === 'authenticated' && user ? (
          <>
            <NavLink className="nav-user" to="/me" end tabIndex={0}>
              {user.displayName}
            </NavLink>
            <NavLink to="/me/entries" tabIndex={0}>
              Мои записи
            </NavLink>
            <button className="nav-button" type="button" onClick={() => void handleLogout(false)}>
              Выйти
            </button>
            <button className="nav-button" type="button" onClick={() => void handleLogout(true)}>
              Выйти везде
            </button>
          </>
        ) : null}
        {authStatus === 'anonymous' ? (
          <NavLink to="/login" tabIndex={0}>
            Вход
          </NavLink>
        ) : null}
        {authStatus !== 'authenticated' ? (
          <NavLink to="/register" tabIndex={0}>
            Регистрация
          </NavLink>
        ) : null}
        <span className={`status status--${apiState}`} role="status" aria-live="polite">
          <span className="status-dot" aria-hidden="true" />
          {API_STATUS_LABELS[apiState]}
        </span>
      </nav>
    </header>
  );
}

export function Layout() {
  const location = useLocation();
  const [apiState, setApiState] = useState<ApiState>('checking');
  const locationKey = `${location.pathname}${location.search}${location.hash}`;
  const pageTitle = routeTitle(location.pathname);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = `${pageTitle} — Authority`;
    }
  }, [pageTitle]);

  useEffect(() => {
    const controller = new AbortController();

    fetch(`${apiBaseUrl}/health/live`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`API responded with ${response.status}`);
        }

        setApiState('online');
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }

        setApiState('offline');
      });

    return () => controller.abort();
  }, []);

  return (
    <div className="page">
      <a className="skip-link" href="#main-content" tabIndex={0}>
        Перейти к основному содержимому
      </a>

      <Topbar key={locationKey} apiState={apiState} />

      <main id="main-content" tabIndex={-1}>
        <Outlet />
      </main>

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {pageTitle}
      </div>

      <footer className="footer">
        <span>{APP_NAME} · веб-платформа обмена знаниями</span>
        <a href="/api/v1/health/live">/api/v1/health/live</a>
      </footer>
    </div>
  );
}
