import { Link } from 'react-router-dom';

import { EmptyState } from '../components/states';

export function NotFoundPage() {
  return (
    <section className="auth-page">
      <div className="auth-card">
        <EmptyState
          title="Страница не найдена"
          description="Такой страницы нет или она была перемещена."
          headingLevel={1}
          action={
            <>
              <Link className="button" to="/">
                На главную
              </Link>
              <Link className="button button--secondary" to="/entries">
                К базе знаний
              </Link>
            </>
          }
        />
      </div>
    </section>
  );
}
