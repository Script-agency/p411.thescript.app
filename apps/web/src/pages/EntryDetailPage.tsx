import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import {
  ApiError,
  deleteEntry,
  fetchEntry,
  publishEntry,
  restoreEntry,
  type EntryRecord,
} from '../api';
import { useAuth } from '../auth/AuthContext';
import { MarkdownPreview } from '../entries/MarkdownPreview';
import {
  canRestoreEntry,
  ENTRY_STATUS_LABELS,
  ENTRY_TYPE_LABELS,
  formatDateTime,
} from '../entries/entry-ui';

export function EntryDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, status: authStatus } = useAuth();
  const [entry, setEntry] = useState<EntryRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id || authStatus === 'loading') {
      return;
    }

    let active = true;

    fetchEntry(id)
      .then((response) => {
        if (!active) {
          return;
        }

        setEntry(response);
        setError(null);
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }

        setEntry(null);
        setError(
          requestError instanceof ApiError && requestError.status === 404
            ? 'Запись не найдена или недоступна'
            : requestError instanceof ApiError
              ? requestError.message
              : 'Не удалось загрузить запись',
        );
      });

    return () => {
      active = false;
    };
  }, [authStatus, id, reloadToken]);

  async function handlePublish(): Promise<void> {
    if (!entry) {
      return;
    }

    setBusy(true);
    setMessage(null);

    try {
      await publishEntry(entry.id);
      setMessage('Запись опубликована.');
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setMessage(
        requestError instanceof ApiError ? requestError.message : 'Не удалось опубликовать запись',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!entry || !window.confirm(`Удалить запись «${entry.title}»?`)) {
      return;
    }

    setBusy(true);
    setMessage(null);

    try {
      await deleteEntry(entry.id);
      setMessage('Запись удалена.');
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setMessage(
        requestError instanceof ApiError ? requestError.message : 'Не удалось удалить запись',
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore(): Promise<void> {
    if (!entry) {
      return;
    }

    setBusy(true);
    setMessage(null);

    try {
      await restoreEntry(entry.id);
      setMessage('Запись восстановлена.');
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setMessage(
        requestError instanceof ApiError ? requestError.message : 'Не удалось восстановить запись',
      );
    } finally {
      setBusy(false);
    }
  }

  if (authStatus === 'loading' || (entry === null && !error)) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <p className="muted">Загружаем запись…</p>
        </div>
      </section>
    );
  }

  if (error || !entry) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <h1 className="auth-title">Запись недоступна</h1>
          <p className="lead">{error ?? 'Запись не найдена'}</p>
          <Link className="button" to={user ? '/me/entries' : '/'}>
            {user ? 'К моим записям' : 'На главную'}
          </Link>
        </div>
      </section>
    );
  }

  const isAuthor = user?.id === entry.authorId;
  const canManage = Boolean(
    user &&
    (isAuthor ||
      (user.globalRole === 'admin' && entry.roomId === null && entry.status !== 'draft')),
  );
  const canPublish = Boolean(isAuthor && entry.status === 'draft' && entry.deletedAt === null);
  const canRestore = canManage && entry.status === 'deleted' && canRestoreEntry(entry);

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <Link className="text-link" to={user ? '/me/entries' : '/'}>
          ← {user ? 'Мои записи' : 'На главную'}
        </Link>

        <div className="entry-detail-head">
          <div>
            <p className="eyebrow">
              {ENTRY_TYPE_LABELS[entry.type]} · {ENTRY_STATUS_LABELS[entry.status]}
            </p>
            <h1 className="auth-title">{entry.title}</h1>
          </div>
          <div className="entry-badges">
            <span className={`badge badge--${entry.status}`}>
              {ENTRY_STATUS_LABELS[entry.status]}
            </span>
          </div>
        </div>

        <p className="lead">{entry.description || 'Описание не заполнено'}</p>

        {message ? <p className="alert alert--success">{message}</p> : null}

        <div className="entry-actions">
          {canPublish ? (
            <button
              className="button"
              type="button"
              disabled={busy}
              onClick={() => void handlePublish()}
            >
              {busy ? 'Публикуем…' : 'Опубликовать'}
            </button>
          ) : null}

          {canManage && entry.status !== 'deleted' ? (
            <Link className="button button--secondary" to={`/entries/${entry.id}/edit`}>
              Редактировать
            </Link>
          ) : null}

          {canManage && entry.status !== 'deleted' ? (
            <button
              className="button button--secondary"
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
            >
              {busy ? 'Удаляем…' : 'Удалить'}
            </button>
          ) : null}

          {canRestore ? (
            <button
              className="button button--secondary"
              type="button"
              disabled={busy}
              onClick={() => void handleRestore()}
            >
              {busy ? 'Восстанавливаем…' : 'Восстановить'}
            </button>
          ) : null}

          {entry.status === 'deleted' && !canRestore && canManage ? (
            <span className="muted">Срок восстановления истёк</span>
          ) : null}
        </div>

        <div className="entry-meta entry-meta--detail">
          <span>Категория: {entry.category?.name ?? 'не выбрана'}</span>
          <span>Язык: {entry.language ?? 'не указан'}</span>
          <span>Просмотров: {entry.viewsCount}</span>
          <span>Создана: {formatDateTime(entry.createdAt)}</span>
          <span>Обновлена: {formatDateTime(entry.updatedAt)}</span>
          {entry.publishedAt ? (
            <span>Опубликована: {formatDateTime(entry.publishedAt)}</span>
          ) : null}
          {entry.deletedAt ? <span>Удалена: {formatDateTime(entry.deletedAt)}</span> : null}
          {entry.restoreUntil ? (
            <span>Окончательное удаление: {formatDateTime(entry.restoreUntil)}</span>
          ) : null}
        </div>

        {entry.tags.length > 0 ? (
          <div className="entry-tags">
            {entry.tags.map((tag) => (
              <span className="tag" key={tag.id}>
                {tag.name}
              </span>
            ))}
          </div>
        ) : null}

        <div className="entry-markdown">
          <MarkdownPreview markdown={entry.bodyMd} />
        </div>
      </div>
    </section>
  );
}
