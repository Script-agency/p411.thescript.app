import { useEffect, useState } from 'react';

import { API_PREFIX, APP_NAME } from '@authority/shared';

type ApiState = 'checking' | 'online' | 'offline';

const apiBaseUrl = import.meta.env.VITE_API_URL ?? `http://localhost:3000${API_PREFIX}`;

function App() {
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
        <a className="brand" href="/" aria-label="Authority — на главную">
          <span className="brand-mark">A</span>
          <span>{APP_NAME}</span>
        </a>
        <span className={`status status--${apiState}`}>
          <span className="status-dot" />
          {apiStatusLabel}
        </span>
      </header>

      <main>
        <section className="hero">
          <p className="eyebrow">MVP · этап 0</p>
          <h1>База знаний, которая не теряется вместе с командой.</h1>
          <p className="lead">
            Каркас платформы уже работает. Дальше добавляем аккаунты, записи, поиск и
            администрирование.
          </p>
        </section>

        <section className="cards" aria-label="Компоненты каркаса">
          <article className="card">
            <span className="card-icon">01</span>
            <h2>SPA-клиент</h2>
            <p>React, TypeScript и Vite. Общие контракты подключены из пакета shared.</p>
            <code>apps/web</code>
          </article>
          <article className="card">
            <span className="card-icon">02</span>
            <h2>API-сервер</h2>
            <p>NestJS с версионированным префиксом и проверкой состояния сервиса.</p>
            <code>apps/api</code>
          </article>
          <article className="card">
            <span className="card-icon">03</span>
            <h2>Общие контракты</h2>
            <p>Типы и константы, которые используют и backend, и frontend.</p>
            <code>packages/shared</code>
          </article>
        </section>
      </main>

      <footer className="footer">
        <span>{APP_NAME} · веб-платформа обмена знаниями</span>
        <a href="/api/v1/health/live">/api/v1/health/live</a>
      </footer>
    </div>
  );
}

export default App;
