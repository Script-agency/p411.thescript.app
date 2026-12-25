import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import {
  ApiError,
  fetchAdminUsers,
  updateAdminUser,
  type AdminUserListResponse,
  type AdminUserUpdateInput,
  type AuthUser,
} from '../api';
import { useAuth } from '../auth/AuthContext';
import { formatDateTime } from '../entries/entry-ui';

type RoleFilter = '' | AuthUser['globalRole'];
type StatusFilter = '' | AuthUser['status'];

const ROLE_LABELS: Record<AuthUser['globalRole'], string> = {
  user: 'Пользователь',
  admin: 'Администратор',
};

const STATUS_LABELS: Record<AuthUser['status'], string> = {
  active: 'Активен',
  blocked: 'Заблокирован',
};

function userActionError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code === 'LAST_ADMIN_PROTECTED') {
      return 'Нельзя снять роль или заблокировать последнего активного администратора.';
    }

    if (error.code === 'CANNOT_BLOCK_SELF') {
      return 'Нельзя заблокировать собственный аккаунт.';
    }

    return error.message;
  }

  return fallback;
}

export function AdminUsersPage() {
  const { status: authStatus, user, updateUser } = useAuth();
  const [data, setData] = useState<AdminUserListResponse | null>(null);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('');
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const isAdmin = authStatus === 'authenticated' && user?.globalRole === 'admin';

  useEffect(() => {
    if (!isAdmin) {
      return;
    }

    let active = true;

    fetchAdminUsers({
      page,
      pageSize: 10,
      q: query || undefined,
      role: roleFilter || undefined,
      status: statusFilter || undefined,
      sort: 'createdAt:desc',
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
        setError(userActionError(requestError, 'Не удалось загрузить пользователей'));
      });

    return () => {
      active = false;
    };
  }, [isAdmin, page, query, roleFilter, statusFilter, reloadToken]);

  function handleSearch(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setPage(1);
    setQuery(queryInput.trim());
  }

  function resetFilters(): void {
    setQueryInput('');
    setQuery('');
    setRoleFilter('');
    setStatusFilter('');
    setPage(1);
  }

  async function runAction(
    target: AuthUser,
    input: AdminUserUpdateInput,
    confirmation: string,
    successMessage: string,
  ): Promise<void> {
    if (!window.confirm(confirmation)) {
      return;
    }

    setBusyId(target.id);
    setMessage(null);
    setError(null);

    try {
      const updated = await updateAdminUser(target.id, input);

      if (user?.id === updated.id) {
        updateUser(updated);
      }

      setMessage(successMessage);
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setError(userActionError(requestError, 'Не удалось обновить пользователя'));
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

  if (authStatus === 'anonymous' || !user) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <h1 className="auth-title">Нужен вход</h1>
          <p className="lead">Администрирование доступно только после входа.</p>
          <Link className="button" to="/login">
            Войти
          </Link>
        </div>
      </section>
    );
  }

  if (user.globalRole !== 'admin') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <h1 className="auth-title">Доступ запрещён</h1>
          <p className="lead">Раздел доступен только администраторам платформы.</p>
          <Link className="button" to="/">
            На главную
          </Link>
        </div>
      </section>
    );
  }

  const selfId = user.id;

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <p className="eyebrow">Администрирование</p>
        <h1 className="auth-title">Пользователи</h1>
        <p className="muted">
          Блокировка, роли и управление сессиями. Действия администраторов записываются в журнал
          аудита.
        </p>

        <form className="admin-toolbar" onSubmit={handleSearch}>
          <label className="filter-control admin-search">
            <span>Поиск</span>
            <input
              type="search"
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder="Email или имя"
              maxLength={200}
            />
          </label>

          <label className="filter-control">
            <span>Роль</span>
            <select
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value as RoleFilter);
                setPage(1);
              }}
            >
              <option value="">Все роли</option>
              <option value="user">Пользователь</option>
              <option value="admin">Администратор</option>
            </select>
          </label>

          <label className="filter-control">
            <span>Статус</span>
            <select
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as StatusFilter);
                setPage(1);
              }}
            >
              <option value="">Все статусы</option>
              <option value="active">Активные</option>
              <option value="blocked">Заблокированные</option>
            </select>
          </label>

          <div className="admin-toolbar-actions">
            <button className="button button--small" type="submit">
              Найти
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

        {message ? <p className="alert alert--success">{message}</p> : null}
        {error ? <p className="alert alert--error">{error}</p> : null}

        {data === null && !error ? <p className="muted">Загружаем пользователей…</p> : null}

        {data && data.items.length === 0 ? (
          <div className="empty-state">
            <h2>Пользователи не найдены</h2>
            <p className="muted">Измените поисковый запрос или сбросьте фильтры.</p>
          </div>
        ) : null}

        {data && data.items.length > 0 ? (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table" aria-busy={busyId !== null}>
                <thead>
                  <tr>
                    <th scope="col">Пользователь</th>
                    <th scope="col">Роль</th>
                    <th scope="col">Статус</th>
                    <th scope="col">Последний вход</th>
                    <th scope="col">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((target) => {
                    const isSelf = target.id === selfId;
                    const isBusy = busyId === target.id;
                    const roleConfirmation =
                      target.globalRole === 'admin'
                        ? `Снять роль администратора с пользователя ${target.email}${
                            isSelf ? ' (собственный аккаунт)' : ''
                          }?`
                        : `Назначить пользователя ${target.email} администратором?`;

                    return (
                      <tr key={target.id}>
                        <td>
                          <div className="admin-user-cell">
                            <strong>
                              {target.displayName}
                              {isSelf ? <span className="admin-self"> (вы)</span> : null}
                            </strong>
                            <span className="muted">{target.email}</span>
                            <span className="muted">
                              {target.emailVerifiedAt
                                ? 'Email подтверждён'
                                : 'Email не подтверждён'}
                            </span>
                          </div>
                        </td>
                        <td>{ROLE_LABELS[target.globalRole]}</td>
                        <td>
                          <span
                            className={`admin-chip admin-chip--${target.status}`}
                            data-status={target.status}
                          >
                            {STATUS_LABELS[target.status]}
                          </span>
                        </td>
                        <td>{formatDateTime(target.lastLoginAt)}</td>
                        <td>
                          <div className="admin-actions">
                            <button
                              className="button button--secondary button--small"
                              type="button"
                              disabled={isBusy}
                              aria-label={`Изменить роль пользователя ${target.email}`}
                              onClick={() =>
                                void runAction(
                                  target,
                                  {
                                    globalRole: target.globalRole === 'admin' ? 'user' : 'admin',
                                  },
                                  roleConfirmation,
                                  'Роль пользователя обновлена.',
                                )
                              }
                            >
                              {target.globalRole === 'admin'
                                ? 'Снять администратора'
                                : 'Назначить администратором'}
                            </button>

                            {target.status === 'active' ? (
                              <button
                                className="button button--secondary button--small"
                                type="button"
                                disabled={isBusy || isSelf}
                                title={
                                  isSelf ? 'Нельзя заблокировать собственный аккаунт' : undefined
                                }
                                aria-label={`Заблокировать пользователя ${target.email}`}
                                onClick={() =>
                                  void runAction(
                                    target,
                                    { status: 'blocked' },
                                    `Заблокировать пользователя ${target.email}? Все его сессии будут завершены.`,
                                    'Пользователь заблокирован, сессии завершены.',
                                  )
                                }
                              >
                                Заблокировать
                              </button>
                            ) : (
                              <button
                                className="button button--secondary button--small"
                                type="button"
                                disabled={isBusy}
                                aria-label={`Разблокировать пользователя ${target.email}`}
                                onClick={() =>
                                  void runAction(
                                    target,
                                    { status: 'active' },
                                    `Разблокировать пользователя ${target.email}?`,
                                    'Пользователь разблокирован.',
                                  )
                                }
                              >
                                Разблокировать
                              </button>
                            )}

                            <button
                              className="button button--secondary button--small"
                              type="button"
                              disabled={isBusy}
                              aria-label={`Завершить сессии пользователя ${target.email}`}
                              onClick={() =>
                                void runAction(
                                  target,
                                  { revokeSessions: true },
                                  isSelf
                                    ? 'Завершить все сессии вашего аккаунта, включая текущую?'
                                    : `Завершить все активные сессии пользователя ${target.email}?`,
                                  'Сессии пользователя завершены.',
                                )
                              }
                            >
                              Завершить сессии
                            </button>

                            <button
                              className="button button--secondary button--small"
                              type="button"
                              disabled={isBusy}
                              aria-label={`Отправить сброс пароля пользователю ${target.email}`}
                              onClick={() =>
                                void runAction(
                                  target,
                                  { initiatePasswordReset: true },
                                  `Отправить ссылку для сброса пароля на ${target.email}?`,
                                  'Ссылка для сброса пароля отправлена.',
                                )
                              }
                            >
                              Сбросить пароль
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pagination">
              <span className="muted">Всего пользователей: {data.pagination.total}</span>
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
