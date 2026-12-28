import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { ApiError, fetchAuditEvents, type AuditEvent, type AuditListResponse } from '../api';
import { formatAuditAction, KNOWN_AUDIT_ACTIONS } from '../audit/audit-ui';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, ErrorState, ForbiddenState, LoadingState } from '../components/states';
import { formatDateTime } from '../entries/entry-ui';
import { errorTitle, userErrorMessage } from '../ui/errors';

type AuditFilterDraft = {
  actor: string;
  action: string;
  targetType: string;
  targetId: string;
  dateFrom: string;
  dateTo: string;
};

const EMPTY_FILTERS: AuditFilterDraft = {
  actor: '',
  action: '',
  targetType: '',
  targetId: '',
  dateFrom: '',
  dateTo: '',
};

function auditError(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.code === 'INVALID_DATE_RANGE') {
    return 'Дата начала не может быть позже даты окончания. Исправьте период и повторите запрос.';
  }

  return userErrorMessage(error, fallback);
}

function eventDetails(event: AuditEvent): string {
  return JSON.stringify(
    {
      eventId: event.id,
      actorId: event.actorId,
      targetType: event.targetType,
      targetId: event.targetId,
      ip: event.ip,
      userAgent: event.userAgent,
      metadata: event.metadata,
    },
    null,
    2,
  );
}

export function AdminAuditPage() {
  const { status: authStatus, user } = useAuth();
  const [data, setData] = useState<AuditListResponse | null>(null);
  const [draft, setDraft] = useState<AuditFilterDraft>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<AuditFilterDraft>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const isAdmin = authStatus === 'authenticated' && user?.globalRole === 'admin';

  useEffect(() => {
    if (!isAdmin) {
      return;
    }

    let active = true;

    fetchAuditEvents({
      page,
      pageSize: 10,
      actor: filters.actor || undefined,
      action: filters.action || undefined,
      targetType: filters.targetType || undefined,
      targetId: filters.targetId || undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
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
        setError(requestError);
      });

    return () => {
      active = false;
    };
  }, [isAdmin, page, filters, reloadToken]);

  function updateDraft(key: keyof AuditFilterDraft, value: string): void {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setPage(1);
    setFilters({
      actor: draft.actor.trim(),
      action: draft.action.trim(),
      targetType: draft.targetType,
      targetId: draft.targetId.trim(),
      dateFrom: draft.dateFrom,
      dateTo: draft.dateTo,
    });
    setReloadToken((value) => value + 1);
  }

  function resetFilters(): void {
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setPage(1);
    setReloadToken((value) => value + 1);
  }

  if (authStatus === 'loading') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <LoadingState label="Проверяем сессию…" compact />
        </div>
      </section>
    );
  }

  if (authStatus === 'anonymous' || !user) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <ForbiddenState
            title="Нужен вход"
            description="Журнал аудита доступен только после входа."
            action={
              <Link className="button" to="/login">
                Войти
              </Link>
            }
          />
        </div>
      </section>
    );
  }

  if (user.globalRole !== 'admin') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <ForbiddenState
            title="Доступ запрещён"
            description="Журнал аудита доступен только администраторам платформы."
            action={
              <Link className="button" to="/">
                На главную
              </Link>
            }
          />
        </div>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <p className="eyebrow">Администрирование</p>
        <h1 className="auth-title">Журнал аудита</h1>
        <p className="muted">
          Входы, изменения ролей и статусов, модерация и другие значимые действия. Секреты в записи
          не попадают.
        </p>

        <form className="admin-toolbar" onSubmit={handleSubmit}>
          <label className="filter-control admin-search">
            <span>Актор</span>
            <input
              type="search"
              value={draft.actor}
              onChange={(event) => updateDraft('actor', event.target.value)}
              placeholder="Email или имя"
              maxLength={320}
            />
          </label>

          <label className="filter-control">
            <span>Действие</span>
            <input
              type="text"
              value={draft.action}
              onChange={(event) => updateDraft('action', event.target.value)}
              list="audit-actions"
              placeholder="Например, user.blocked"
              maxLength={120}
            />
            <datalist id="audit-actions">
              {KNOWN_AUDIT_ACTIONS.map((action) => (
                <option key={action} value={action} />
              ))}
            </datalist>
          </label>

          <label className="filter-control">
            <span>Тип объекта</span>
            <select
              value={draft.targetType}
              onChange={(event) => updateDraft('targetType', event.target.value)}
            >
              <option value="">Любой</option>
              <option value="user">Пользователь</option>
              <option value="session">Сессия</option>
              <option value="entry">Запись</option>
              <option value="comment">Комментарий</option>
              <option value="category">Категория</option>
              <option value="tag">Тег</option>
              <option value="settings">Настройки</option>
            </select>
          </label>

          <label className="filter-control">
            <span>ID объекта</span>
            <input
              type="text"
              value={draft.targetId}
              onChange={(event) => updateDraft('targetId', event.target.value)}
              placeholder="UUID или идентификатор"
              maxLength={120}
            />
          </label>

          <label className="filter-control">
            <span>Дата от</span>
            <input
              type="date"
              value={draft.dateFrom}
              onChange={(event) => updateDraft('dateFrom', event.target.value)}
            />
          </label>

          <label className="filter-control">
            <span>Дата до</span>
            <input
              type="date"
              value={draft.dateTo}
              onChange={(event) => updateDraft('dateTo', event.target.value)}
            />
          </label>

          <div className="admin-toolbar-actions">
            <button className="button button--small" type="submit">
              Применить
            </button>
            <button
              className="button button--secondary button--small"
              type="button"
              onClick={resetFilters}
            >
              Сбросить
            </button>
          </div>
        </form>

        {error ? (
          <ErrorState
            title={errorTitle(error, 'Не удалось загрузить журнал аудита')}
            message={auditError(error, 'Не удалось загрузить журнал аудита')}
            onRetry={() => {
              setError(null);
              setReloadToken((value) => value + 1);
            }}
          />
        ) : null}

        {data === null && !error ? <LoadingState label="Загружаем журнал аудита…" /> : null}

        {data && data.items.length === 0 ? (
          <EmptyState
            title="Событий не найдено"
            description="Измените фильтры или сбросьте их, чтобы увидеть все события."
            action={
              <button
                className="button button--secondary button--small"
                type="button"
                onClick={resetFilters}
              >
                Сбросить фильтры
              </button>
            }
          />
        ) : null}

        {data && data.items.length > 0 ? (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Дата</th>
                    <th scope="col">Актор</th>
                    <th scope="col">Действие</th>
                    <th scope="col">Объект</th>
                    <th scope="col">Детали</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((event) => (
                    <tr key={event.id}>
                      <td>{formatDateTime(event.createdAt)}</td>
                      <td>
                        {event.actor ? (
                          <div className="admin-user-cell">
                            <strong>{event.actor.displayName}</strong>
                            <span className="muted">{event.actor.email}</span>
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        {formatAuditAction(event.action)}
                        <code className="audit-action-code">{event.action}</code>
                      </td>
                      <td>
                        {event.targetType || event.targetId ? (
                          <div className="admin-user-cell">
                            {event.targetType ? <span>{event.targetType}</span> : null}
                            {event.targetId ? (
                              <span className="muted">{event.targetId}</span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td>
                        <details className="audit-details">
                          <summary>Показать</summary>
                          <pre>{eventDetails(event)}</pre>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <span className="muted">Всего событий: {data.pagination.total}</span>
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
