import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { ApiError, fetchEntries, type EntryListResponse } from '../api';
import { useAuth } from '../auth/AuthContext';
import { EntryCard } from '../entries/EntryCard';

const PAGE_SIZE = 10;

export function EntriesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const categoryId = searchParams.get('categoryId') ?? '';
  const authorId = searchParams.get('authorId') ?? '';
  const tag = searchParams.get('tag') ?? '';
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const [data, setData] = useState<EntryListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    fetchEntries({
      page,
      pageSize: PAGE_SIZE,
      categoryId: categoryId || undefined,
      authorId: authorId || undefined,
      tag: tag || undefined,
      sort: 'publishedAt:desc',
    })
      .then((response) => {
        if (!active) {
          return;
        }

        setData(response);
        setError(null);
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }

        setData(null);
        setError(
          requestError instanceof ApiError ? requestError.message : 'Не удалось загрузить записи',
        );
      });

    return () => {
      active = false;
    };
  }, [authorId, categoryId, page, tag]);

  function setPage(nextPage: number): void {
    const next = new URLSearchParams(searchParams);

    if (nextPage <= 1) {
      next.delete('page');
    } else {
      next.set('page', String(nextPage));
    }

    setSearchParams(next);
  }

  const hasFilters = Boolean(categoryId || authorId || tag);
  const filterAuthor = data?.items[0]?.author.displayName;
  const filterCategory = data?.items[0]?.category?.name;

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <div className="entries-heading">
          <div>
            <p className="eyebrow">Публичная база знаний</p>
            <h1 className="auth-title">Записи</h1>
          </div>
          {user ? (
            <div className="entries-heading-actions">
              <Link className="button button--small" to="/entries/new">
                Создать запись
              </Link>
            </div>
          ) : null}
        </div>

        {hasFilters ? (
          <div className="entries-toolbar">
            <span className="tag">
              {authorId
                ? `Автор: ${filterAuthor ?? 'выбранный автор'}`
                : categoryId
                  ? `Категория: ${filterCategory ?? 'выбранная категория'}`
                  : `Тег: ${tag}`}
            </span>
            <button
              className="button button--secondary button--small"
              type="button"
              onClick={() => setSearchParams({})}
            >
              Сбросить фильтр
            </button>
          </div>
        ) : null}

        {error ? <p className="alert alert--error">{error}</p> : null}
        {data === null && !error ? <p className="muted">Загружаем записи…</p> : null}

        {data && data.items.length === 0 ? (
          <div className="empty-state">
            <h2>Записей нет</h2>
            <p className="muted">Опубликованные материалы появятся здесь.</p>
          </div>
        ) : null}

        {data && data.items.length > 0 ? (
          <>
            <div className="entry-list">
              {data.items.map((entry) => (
                <EntryCard entry={entry} key={entry.id} />
              ))}
            </div>

            <div className="pagination">
              <span className="muted">Всего записей: {data.pagination.total}</span>
              <div className="pagination-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Назад
                </button>
                <span className="muted">
                  {data.pagination.page} / {Math.max(1, data.pagination.totalPages)}
                </span>
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={page >= data.pagination.totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  Вперёд
                </button>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
