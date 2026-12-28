import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import {
  deleteEntry,
  fetchMyEntries,
  restoreEntry,
  type EntryListResponse,
  type EntryStatus,
  type EntrySummary,
  type EntryType,
} from '../api';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, ErrorState, ForbiddenState, LoadingState } from '../components/states';
import { usePlatformSettings } from '../settings/PlatformSettingsContext';
import { EntryCard } from '../entries/EntryCard';
import { canRestoreEntry, ENTRY_STATUS_LABELS, ENTRY_TYPE_LABELS } from '../entries/entry-ui';
import { Alert } from '../ui/Alert';
import { useConfirm } from '../ui/confirm';
import { errorTitle, userErrorMessage } from '../ui/errors';

export function MyEntriesPage() {
  const { status: authStatus } = useAuth();
  const { limits } = usePlatformSettings();
  const restoreWindowDays = limits.restoreWindowDays;
  const confirm = useConfirm();
  const [data, setData] = useState<EntryListResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionMessage, setActionMessage] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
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
        setError(requestError);
      });

    return () => {
      active = false;
    };
  }, [authStatus, page, statusFilter, typeFilter, reloadToken]);

  async function handleDelete(entry: EntrySummary): Promise<void> {
    const confirmed = await confirm({
      title: 'Удаление записи',
      message: `Удалить запись «${entry.title}»? Она будет скрыта; восстановить её можно в течение ${restoreWindowDays} дней.`,
      confirmLabel: 'Удалить',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    setBusyId(entry.id);
    setActionMessage(null);
    setActionError(null);

    try {
      await deleteEntry(entry.id);
      setActionMessage({
        tone: 'success',
        text: `Запись удалена. Восстановить её можно в течение ${restoreWindowDays} дней.`,
      });
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setActionError(userErrorMessage(requestError, 'Не удалось удалить запись'));
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestore(entry: EntrySummary): Promise<void> {
    setBusyId(entry.id);
    setActionMessage(null);
    setActionError(null);

    try {
      await restoreEntry(entry.id);
      setActionMessage({ tone: 'success', text: 'Запись восстановлена.' });
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setActionError(userErrorMessage(requestError, 'Не удалось восстановить запись'));
    } finally {
      setBusyId(null);
    }
  }

  function retryLoad(): void {
    setError(null);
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

  if (authStatus === 'anonymous') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <ForbiddenState
            title="Нужен вход"
            description="Список своих записей доступен только после входа."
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

        {actionMessage ? <Alert tone={actionMessage.tone}>{actionMessage.text}</Alert> : null}
        {actionError ? <Alert tone="error">{actionError}</Alert> : null}
        {error ? (
          <ErrorState
            title={errorTitle(error, 'Не удалось загрузить свои записи')}
            message={userErrorMessage(error, 'Не удалось загрузить свои записи')}
            onRetry={retryLoad}
          />
        ) : null}

        {data === null && !error ? <LoadingState label="Загружаем записи…" /> : null}

        {data && data.items.length === 0 ? (
          <EmptyState
            title="Записей пока нет"
            description="Созданные вами статьи и фрагменты кода появятся здесь."
            action={
              <Link className="button button--small" to="/entries/new">
                Создать первую запись
              </Link>
            }
          />
        ) : null}

        {data && data.items.length > 0 ? (
          <>
            <div className="entry-list">
              {data.items.map((entry) => (
                <EntryCard entry={entry} key={entry.id}>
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
                </EntryCard>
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
