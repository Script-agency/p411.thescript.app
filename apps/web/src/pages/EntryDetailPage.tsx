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
import { AttachmentsSection } from '../entries/AttachmentsSection';
import { CommentsSection } from '../entries/CommentsSection';
import { CopyTextButton } from '../entries/CopyTextButton';
import { EntryAuthor } from '../entries/EntryAuthor';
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
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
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
        setErrorStatus(null);
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }

        setEntry(null);
        setErrorStatus(requestError instanceof ApiError ? requestError.status : null);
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
    const title = errorStatus === 403 ? 'Доступ запрещён' : 'Запись недоступна';

    return (
      <section className="auth-page">
        <div className="auth-card">
          <h1 className="auth-title">{title}</h1>
          <p className="lead">{error ?? 'Запись не найдена'}</p>
          <Link className="text-link" to={user ? '/me/entries' : '/'}>
            ← {user ? 'К моим записям' : 'На главную'}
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
  const canUploadAttachments = Boolean(
    canManage && entry.status !== 'deleted' && entry.deletedAt === null,
  );
  const canPublish = Boolean(isAuthor && entry.status === 'draft' && entry.deletedAt === null);
  const canRestore = canManage && entry.status === 'deleted' && canRestoreEntry(entry);
  const canModerateComments = Boolean(
    user?.globalRole === 'admin' && entry.roomId === null && entry.status !== 'draft',
  );
  const currentUrl = window.location.href;

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <Link className="text-link" to={user ? '/me/entries' : '/'}>
          ← {user ? 'Мои записи' : 'На главную'}
        </Link>

        <header className="entry-detail-head">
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
            {entry.isOfficialTemplate ? (
              <span className="badge badge--template">Официальный шаблон</span>
            ) : null}
          </div>
        </header>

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

        <div className="entry-detail-layout">
          <div className="entry-detail-main">
            <div className="entry-markdown">
              <MarkdownPreview markdown={entry.bodyMd} />
            </div>

            <AttachmentsSection entryId={entry.id} canUpload={canUploadAttachments} />

            <section className="entry-ai-placeholder" aria-labelledby="entry-ai-title">
              <div>
                <p className="eyebrow">Скоро</p>
                <h2 id="entry-ai-title">ИИ-действия</h2>
                <p className="muted">
                  Объяснить запись, улучшить текст и сгенерировать примеры можно будет после
                  подключения ИИ на этапе 3.
                </p>
              </div>
              <div className="entry-actions">
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled
                  title="Доступно после подключения ИИ"
                >
                  Объяснить
                </button>
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled
                  title="Доступно после подключения ИИ"
                >
                  Улучшить
                </button>
                <button
                  className="button button--secondary button--small"
                  type="button"
                  disabled
                  title="Доступно после подключения ИИ"
                >
                  Пример
                </button>
              </div>
            </section>
          </div>

          <aside className="entry-detail-sidebar" aria-label="Сведения о записи">
            <section className="entry-detail-panel">
              <p className="eyebrow">Автор</p>
              <Link className="entry-author-link" to={`/entries?authorId=${entry.authorId}`}>
                <EntryAuthor author={entry.author} />
              </Link>
            </section>

            <section className="entry-detail-panel">
              <p className="eyebrow">Сведения</p>
              <dl className="entry-facts">
                <div>
                  <dt>Категория</dt>
                  <dd>
                    {entry.category ? (
                      <Link to={`/entries?categoryId=${entry.categoryId}`}>
                        {entry.category.name}
                      </Link>
                    ) : (
                      'не выбрана'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Язык</dt>
                  <dd>{entry.language ?? 'не указан'}</dd>
                </div>
                <div>
                  <dt>Видимость</dt>
                  <dd>{entry.roomId ? 'Комната' : 'Глобальная БЗ'}</dd>
                </div>
                <div>
                  <dt>Шаблон</dt>
                  <dd>{entry.isOfficialTemplate ? 'официальный' : 'нет'}</dd>
                </div>
                <div>
                  <dt>Просмотры</dt>
                  <dd>{entry.viewsCount}</dd>
                </div>
                <div>
                  <dt>Создана</dt>
                  <dd>{formatDateTime(entry.createdAt)}</dd>
                </div>
                <div>
                  <dt>Обновлена</dt>
                  <dd>{formatDateTime(entry.updatedAt)}</dd>
                </div>
                {entry.publishedAt ? (
                  <div>
                    <dt>Опубликована</dt>
                    <dd>{formatDateTime(entry.publishedAt)}</dd>
                  </div>
                ) : null}
                {entry.deletedAt ? (
                  <div>
                    <dt>Удалена</dt>
                    <dd>{formatDateTime(entry.deletedAt)}</dd>
                  </div>
                ) : null}
                {entry.restoreUntil ? (
                  <div>
                    <dt>Окончательное удаление</dt>
                    <dd>{formatDateTime(entry.restoreUntil)}</dd>
                  </div>
                ) : null}
              </dl>
            </section>

            {entry.tags.length > 0 ? (
              <section className="entry-detail-panel">
                <p className="eyebrow">Теги</p>
                <div className="entry-tags">
                  {entry.tags.map((tag) => (
                    <Link
                      className="tag"
                      key={tag.id}
                      to={`/entries?tag=${encodeURIComponent(tag.slug)}`}
                    >
                      {tag.name}
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="entry-detail-panel">
              <p className="eyebrow">Копирование</p>
              <div className="entry-actions">
                <CopyTextButton text={entry.title} label="Копировать заголовок" />
                <CopyTextButton
                  text={entry.description}
                  label="Копировать описание"
                  disabled={!entry.description}
                />
                <CopyTextButton text={entry.bodyMd} label="Копировать Markdown" />
                <CopyTextButton text={currentUrl} label="Копировать ссылку" />
              </div>
            </section>
          </aside>
        </div>

        <CommentsSection
          entryId={entry.id}
          currentUserId={user?.id ?? null}
          canModerate={canModerateComments}
          allowCommenting={entry.status !== 'deleted'}
        />
      </div>
    </section>
  );
}
