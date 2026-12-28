import { Link } from 'react-router-dom';

import { useAuth } from '../auth/AuthContext';

export function HomePage() {
  const { status } = useAuth();

  return (
    <>
      <section className="hero">
        <p className="eyebrow">База знаний команды</p>
        <h1>Знания, которые не теряются: статьи, код и решения в одном месте.</h1>
        <p className="lead">
          Authority помогает команде публиковать проверенные материалы, быстро находить нужное через
          полнотекстовый поиск и обсуждать детали в комментариях.
        </p>
        <div className="hero-actions">
          <Link className="button" to="/entries">
            Открыть базу знаний
          </Link>
          <Link className="button button--secondary" to="/search">
            Перейти к поиску
          </Link>
          {status === 'authenticated' ? (
            <Link className="button button--secondary" to="/me">
              Мой профиль
            </Link>
          ) : (
            <>
              <Link className="button button--secondary" to="/register">
                Зарегистрироваться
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

      <section className="cards" aria-label="Возможности">
        <article className="card">
          <span className="card-icon">01</span>
          <h2>Статьи и сниппеты</h2>
          <p>Markdown-редактор, подсветка кода, теги, категории и версионирование материалов.</p>
        </article>
        <article className="card">
          <span className="card-icon">02</span>
          <h2>Полнотекстовый поиск</h2>
          <p>Поиск по заголовкам, описаниям, коду и вложениям с подсветкой совпадений.</p>
        </article>
        <article className="card">
          <span className="card-icon">03</span>
          <h2>Работа команды</h2>
          <p>Комментарии, роли, аудит действий и безопасная загрузка вложений с проверкой.</p>
        </article>
      </section>
    </>
  );
}
