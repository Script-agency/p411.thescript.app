import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import {
  ApiError,
  deleteEntry,
  fetchMyEntries,
  restoreEntry,
  type EntryListResponse,
  type EntryStatus,
  type EntrySummary,
  type EntryType,
} from '../api';
import { useAuth } from '../auth/AuthContext';
import {
  canRestoreEntry,
  ENTRY_STATUS_LABELS,
  ENTRY_TYPE_LABELS,
  formatDateTime,
} from '../entries/entry-ui';

export function MyEntriesPage() {
  const { status: authStatus } = useAuth();
  const [data, setData] = useState<EntryListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<EntryStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState<EntryType | ''>('');
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus !== 'authenticated') {
      return;
    }

    let active = true;

    fetchMyEntries({
      page,
      pageSize: 10,
      status: statusFilter || undefined,
      type: typeFilter || undefined,
      sort: 'updatedAt:desc',
    })
      .then((response) => {
        if (!active) {
          return;
        }

        const lastPage = Math.max(1, response.pagination.totalPages);

        if (page > lastPage) {
          setPage(lastPage);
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
          requestError instanceof ApiError
            ? requestError.message
            : 'Не удалось загрузить свои записи',
        );
      });

    return () => {
      active = false;
    };
  }, [authStatus, page, statusFilter, typeFilter, reloadToken]);

  async function handleDelete(entry: EntrySummary): Promise<void> {
    if (!window.confirm(`Удалить запись «${entry.title}»?`)) {
      return;
    }

    setBusyId(entry.id);
    setActionMessage(null);

    try {
      await deleteEntry(entry.id);
      setActionMessage('Запись удалена. Восстановить её можно в течение 30 дней.');
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setActionMessage(
        requestError instanceof ApiError ? requestError.message : 'Не удалось удалить запись',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestore(entry: EntrySummary): Promise<void> {
    setBusyId(entry.id);
    setActionMessage(null);

    try {
      await restoreEntry(entry.id);
      setActionMessage('Запись восстановлена.');
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setActionMessage(
        requestError instanceof ApiError ? requestError.message : 'Не удалось восстановить запись',
      );
    } finally {
      setBusyId(null);
    }
  }

  if (authStatus === 'loading') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <p className="muted">Проверяем сессию…</p>
        </div>
      </section>
    );
  }

  if (authStatus === 'anonymous') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <h1 className="auth-title">Нужен вход</h1>
          <p className="lead">Список своих записей доступен только после входа.</p>
          <Link className="button" to="/login">
            Войти
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <div className="entries-heading">
          <div>
            <p className="eyebrow">Личный кабинет</p>
            <h1 className="auth-title">Мои записи</h1>
          </div>
          <div className="entries-heading-actions">
            <Link className="button button--small" to="/entries/new">
              Создать запись
            </Link>
            <Link className="text-link" to="/me">
              Настройки профиля
            </Link>
          </div>
        </div>

        <div className="entries-toolbar">
          <label className="filter-control">
            <span>Статус</span>
            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as EntryStatus | '');
                setPage(1);
              }}
            >
              <option value="">Все статусы</option>
              {(Object.keys(ENTRY_STATUS_LABELS) as EntryStatus[]).map((status) => (
                <option key={status} value={status}>
                  {ENTRY_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </label>

          <label className="filter-control">
            <span>Тип</span>
            <select
              value={typeFilter}
              onChange={(event) => {
                setTypeFilter(event.target.value as EntryType | '');
                setPage(1);
              }}
            >
              <option value="">Все типы</option>
              {(Object.keys(ENTRY_TYPE_LABELS) as EntryType[]).map((type) => (
                <option key={type} value={type}>
                  {ENTRY_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {actionMessage ? <p className="alert alert--success">{actionMessage}</p> : null}
        {error ? <p className="alert alert--error">{error}</p> : null}

        {data === null && !error ? <p className="muted">Загружаем записи…</p> : null}

        {data && data.items.length === 0 ? (
          <div className="empty-state">
            <h2>Записей пока нет</h2>
            <p className="muted">Созданные вами статьи и фрагменты кода появятся здесь.</p>
          </div>
        ) : null}

        {data && data.items.length > 0 ? (
          <>
            <div className="entry-list">
              {data.items.map((entry) => (
                <article className="entry-item" key={entry.id}>
                  <div className="entry-item-head">
                    <Link className="entry-item-title" to={`/entries/${entry.id}`}>
                      {entry.title}
                    </Link>
                    <div className="entry-badges">
                      <span className={`badge badge--${entry.status}`}>
                        {ENTRY_STATUS_LABELS[entry.status]}
                      </span>
                      <span className="badge badge--neutral">{ENTRY_TYPE_LABELS[entry.type]}</span>
                    </div>
                  </div>

                  <p className="entry-item-description">{entry.description || 'Без описания'}</p>

                  <div className="entry-meta">
                    <span>{entry.category?.name ?? 'Без категории'}</span>
                    <span>Обновлено: {formatDateTime(entry.updatedAt)}</span>
                    <span>Просмотров: {entry.viewsCount}</span>
                  </div>

                  {entry.status === 'deleted' ? (
                    <p className="muted">
                      Удалена: {formatDateTime(entry.deletedAt)} · окончательно:{' '}
                      {formatDateTime(entry.restoreUntil)}
                    </p>
                  ) : null}

                  <div className="entry-actions">
                    <Link
                      className="button button--secondary button--small"
                      to={`/entries/${entry.id}`}
                    >
                      Открыть
                    </Link>

                    {entry.status !== 'deleted' ? (
                      <Link
                        className="button button--secondary button--small"
                        to={`/entries/${entry.id}/edit`}
                      >
                        Редактировать
                      </Link>
                    ) : null}

                    {entry.status !== 'deleted' ? (
                      <button
                        className="button button--secondary button--small"
                        type="button"
                        disabled={busyId === entry.id}
                        onClick={() => void handleDelete(entry)}
                      >
                        {busyId === entry.id ? 'Удаляем…' : 'Удалить'}
                      </button>
                    ) : null}

                    {canRestoreEntry(entry) ? (
                      <button
                        className="button button--secondary button--small"
                        type="button"
                        disabled={busyId === entry.id}
                        onClick={() => void handleRestore(entry)}
                      >
                        {busyId === entry.id ? 'Восстанавливаем…' : 'Восстановить'}
                      </button>
                    ) : null}

                    {entry.status === 'deleted' && !canRestoreEntry(entry) ? (
                      <span className="muted">Срок восстановления истёк</span>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>

            <div className="pagination">
              <span className="muted">Всего записей: {data.pagination.total}</span>
              <div className="pagination-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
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
                  onClick={() => setPage((value) => value + 1)}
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
