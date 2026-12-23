import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';

import { APP_NAME } from '@authority/shared';

import { apiBaseUrl } from '../api';

type ApiState = 'checking' | 'online' | 'offline';

export function Layout() {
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

  return (
    <div className="page">
      <header className="topbar">
        <Link className="brand" to="/" aria-label={`${APP_NAME} — на главную`}>
          <span className="brand-mark">A</span>
          <span>{APP_NAME}</span>
        </Link>
        <nav className="nav" aria-label="Основная навигация">
          <NavLink to="/register">Регистрация</NavLink>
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
