import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { APP_NAME } from '@authority/shared';

import { apiBaseUrl } from '../api';
import { useAuth } from '../auth/AuthContext';
import { GlobalSearch } from '../search/GlobalSearch';

type ApiState = 'checking' | 'online' | 'offline';

export function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, status: authStatus, logout, logoutAll } = useAuth();
  const [apiState, setApiState] = useState<ApiState>('checking');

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

  const apiStatusLabel = {
    checking: 'проверяем подключение',
    online: 'API доступен',
    offline: 'API недоступен',
  }[apiState];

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

  return (
    <div className="page">
      <header className="topbar">
        <Link className="brand" to="/" aria-label={`${APP_NAME} — на главную`}>
          <span className="brand-mark">A</span>
          <span>{APP_NAME}</span>
        </Link>
        <GlobalSearch key={location.pathname === '/search' ? location.search : 'global-search'} />
        <nav className="nav" aria-label="Основная навигация">
          <NavLink to="/entries" end>
            Записи
          </NavLink>
          {authStatus === 'authenticated' && user?.globalRole === 'admin' ? (
            <>
              <NavLink to="/admin/users">Админка</NavLink>
              <NavLink to="/admin/categories">Категории</NavLink>
              <NavLink to="/admin/tags">Теги</NavLink>
              <NavLink to="/admin/audit">Аудит</NavLink>
              <NavLink to="/admin/settings">Настройки</NavLink>
            </>
          ) : null}
          {authStatus === 'authenticated' && user ? (
            <>
              <NavLink className="nav-user" to="/me" end>
                {user.displayName}
              </NavLink>
              <NavLink to="/me/entries">Мои записи</NavLink>
              <button className="nav-button" type="button" onClick={() => void handleLogout(false)}>
                Выйти
              </button>
              <button className="nav-button" type="button" onClick={() => void handleLogout(true)}>
                Выйти везде
              </button>
            </>
          ) : null}
          {authStatus === 'anonymous' ? <NavLink to="/login">Вход</NavLink> : null}
          {authStatus !== 'authenticated' ? <NavLink to="/register">Регистрация</NavLink> : null}
          <span className={`status status--${apiState}`}>
            <span className="status-dot" />
            {apiStatusLabel}
          </span>
        </nav>
      </header>

      <main>
        <Outlet />
      </main>

      <footer className="footer">
        <span>{APP_NAME} · веб-платформа обмена знаниями</span>
        <a href="/api/v1/health/live">/api/v1/health/live</a>
      </footer>
    </div>
  );
}
