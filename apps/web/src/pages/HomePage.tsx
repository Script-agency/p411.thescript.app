import { Link } from 'react-router-dom';

import { useAuth } from '../auth/AuthContext';

export function HomePage() {
  const { status } = useAuth();

  return (
    <>
      <section className="hero">
        <p className="eyebrow">MVP · этап 1</p>
        <h1>База знаний, которая не теряется вместе с командой.</h1>
        <p className="lead">
          Каркас платформы уже работает. Дальше добавляем аккаунты, записи, поиск и
          администрирование.
        </p>
        <div className="hero-actions">
          {status === 'authenticated' ? (
            <Link className="button" to="/me">
              Открыть профиль
            </Link>
          ) : (
            <>
              <Link className="button" to="/register">
                Создать аккаунт
              </Link>
              {status === 'anonymous' ? (
                <Link className="button button--secondary" to="/login">
                  Войти
                </Link>
              ) : null}
            </>
          )}
        </div>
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
    </>
  );
}
