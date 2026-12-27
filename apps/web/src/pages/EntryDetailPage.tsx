import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import {
  ApiError,
  deleteEntry,
  fetchEntry,
  hideEntry,
  publishEntry,
  restoreEntry,
  unhideEntry,
  unpublishEntry,
  type EntryRecord,
} from '../api';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../ui/Alert';
import { useConfirm } from '../ui/confirm';
import { AttachmentsSection } from '../entries/AttachmentsSection';
import { CommentsSection } from '../entries/CommentsSection';
import { CopyTextButton } from '../entries/CopyTextButton';
import { EntryAuthor } from '../entries/EntryAuthor';
import { EntryDownloadButton } from '../entries/EntryDownloadButton';
import { MarkdownPreview } from '../entries/MarkdownPreview';
import { ErrorState, ForbiddenState, LoadingState } from '../components/states';
import {
  canHideEntry,
  canManageEntry,
  canPublishEntry,
  canRestoreEntry,
  canUnhideEntry,
  canUnpublishEntry,
  ENTRY_STATUS_LABELS,
  ENTRY_TYPE_LABELS,
  entryActionErrorMessage,
  entryLoadErrorMessage,
  formatDateTime,
  type EntryActionActor,
} from '../entries/entry-ui';

export type EntryLifecycleAction =
  'publish' | 'unpublish' | 'hide' | 'unhide' | 'delete' | 'restore';

export type EntryDetailActionEntry = Pick<
  EntryRecord,
  'id' | 'title' | 'authorId' | 'status' | 'deletedAt' | 'roomId' | 'restoreUntil'
>;

const ENTRY_ACTION_REQUESTS: Record<EntryLifecycleAction, (id: string) => Promise<unknown>> = {
  publish: publishEntry,
  unpublish: unpublishEntry,
  hide: hideEntry,
  unhide: unhideEntry,
  delete: deleteEntry,
  restore: restoreEntry,
};

const ENTRY_ACTION_SUCCESS_MESSAGES: Record<EntryLifecycleAction, string> = {
  publish: 'Запись опубликована.',
  unpublish: 'Запись снята с публикации.',
  hide: 'Запись скрыта.',
  unhide: 'Запись возвращена в публикацию.',
  delete: 'Запись удалена.',
  restore: 'Запись восстановлена.',
};

const ENTRY_ACTION_ERROR_FALLBACKS: Record<EntryLifecycleAction, string> = {
  publish: 'Не удалось опубликовать запись',
  unpublish: 'Не удалось снять запись с публикации',
  hide: 'Не удалось скрыть запись',
  unhide: 'Не удалось вернуть запись в публикацию',
  delete: 'Не удалось удалить запись',
  restore: 'Не удалось восстановить запись',
};

export function entryActionConfirmation(
  action: EntryLifecycleAction,
  entry: Pick<EntryDetailActionEntry, 'title'>,
): string | null {
  switch (action) {
    case 'unpublish':
      return `Снять запись «${entry.title}» с публикации? Она станет черновиком и будет доступна только вам.`;
    case 'hide':
      return `Скрыть запись «${entry.title}»? Она исчезнет из публичной выдачи и поиска. Вернуть её в публикацию сможет администратор.`;
    case 'unhide':
      return `Вернуть запись «${entry.title}» в публикацию? Она снова станет доступна в публичной выдаче и поиске.`;
    case 'delete':
      return `Удалить запись «${entry.title}»?`;
    default:
      return null;
  }
}

export interface EntryDetailActionsProps {
  entry: EntryDetailActionEntry;
  user: EntryActionActor | null;
  busyAction: EntryLifecycleAction | null;
  onAction: (action: EntryLifecycleAction) => void;
}

export function EntryDetailActions({ entry, user, busyAction, onAction }: EntryDetailActionsProps) {
  const busy = busyAction !== null;
  const canManage = canManageEntry(entry, user);
  const canPublish = canPublishEntry(entry, user);
  const canUnpublish = canUnpublishEntry(entry, user);
  const canHide = canHideEntry(entry, user);
  const canUnhide = canUnhideEntry(entry, user);
  const canRestore = canManage && entry.status === 'deleted' && canRestoreEntry(entry);
  const pendingLabel = (action: EntryLifecycleAction, idle: string, pending: string) =>
    busyAction === action ? pending : idle;

  return (
    <div className="entry-actions entry-detail-actions" aria-busy={busy || undefined}>
      {canPublish ? (
        <button
          className="button"
          type="button"
          disabled={busy}
          onClick={() => onAction('publish')}
        >
          {pendingLabel('publish', 'Опубликовать', 'Публикуем…')}
        </button>
      ) : null}

      {canUnpublish ? (
        <button
          className="button button--secondary"
          type="button"
          disabled={busy}
          onClick={() => onAction('unpublish')}
        >
          {pendingLabel('unpublish', 'Снять с публикации', 'Снимаем с публикации…')}
        </button>
      ) : null}

      {canHide ? (
        <button
          className="button button--secondary"
          type="button"
          disabled={busy}
          onClick={() => onAction('hide')}
        >
          {pendingLabel('hide', 'Скрыть', 'Скрываем…')}
        </button>
      ) : null}

      {canUnhide ? (
        <button
          className="button button--secondary"
          type="button"
          disabled={busy}
          onClick={() => onAction('unhide')}
        >
          {pendingLabel('unhide', 'Вернуть в публикацию', 'Возвращаем в публикацию…')}
        </button>
      ) : null}

      {canManage && entry.status !== 'deleted' ? (
        <Link
          className="button button--secondary"
          to={`/entries/${entry.id}/edit`}
          aria-disabled={busy || undefined}
          onClick={(event) => {
            if (busy) {
              event.preventDefault();
            }
          }}
        >
          Редактировать
        </Link>
      ) : null}

      {canManage && entry.status !== 'deleted' ? (
        <button
          className="button button--secondary"
          type="button"
          disabled={busy}
          onClick={() => onAction('delete')}
        >
          {pendingLabel('delete', 'Удалить', 'Удаляем…')}
        </button>
      ) : null}

      {canRestore ? (
        <button
          className="button button--secondary"
          type="button"
          disabled={busy}
          onClick={() => onAction('restore')}
        >
          {pendingLabel('restore', 'Восстановить', 'Восстанавливаем…')}
        </button>
      ) : null}

      {entry.status === 'deleted' && !canRestore && canManage ? (
        <span className="muted">Срок восстановления истёк</span>
      ) : null}
    </div>
  );
}

export interface EntryCopyExportPanelProps {
  entryId: string;
  title: string;
  description: string;
  bodyMd: string;
  currentUrl: string;
}

export function EntryCopyExportPanel({
  entryId,
  title,
  description,
  bodyMd,
  currentUrl,
}: EntryCopyExportPanelProps) {
  return (
    <section className="entry-detail-panel">
      <p className="eyebrow">Копирование и экспорт</p>
      <div className="entry-actions">
        <CopyTextButton text={title} label="Копировать заголовок" />
        <CopyTextButton text={description} label="Копировать описание" disabled={!description} />
        <CopyTextButton text={bodyMd} label="Копировать Markdown" />
        <CopyTextButton text={currentUrl} label="Копировать ссылку" />
        <EntryDownloadButton entryId={entryId} />
      </div>
    </section>
  );
}

export function EntryDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, status: authStatus } = useAuth();
  const confirm = useConfirm();
  const [entry, setEntry] = useState<EntryRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<EntryLifecycleAction | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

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
        setError(entryLoadErrorMessage(requestError));
      });

    return () => {
      active = false;
    };
  }, [authStatus, id, reloadToken]);

  async function handleAction(action: EntryLifecycleAction): Promise<void> {
    if (!entry || busyAction !== null) {
      return;
    }

    const confirmation = entryActionConfirmation(action, entry);

    if (confirmation) {
      const confirmed = await confirm({
        title: 'Подтвердите действие с записью',
        message: confirmation,
        confirmLabel:
          action === 'delete' ? 'Удалить' : action === 'hide' ? 'Скрыть' : 'Подтвердить',
        tone: action === 'delete' || action === 'hide' ? 'danger' : 'default',
      });

      if (!confirmed) {
        return;
      }
    }

    setBusyAction(action);
    setMessage(null);
    setActionError(null);

    try {
      await ENTRY_ACTION_REQUESTS[action](entry.id);
      setMessage(ENTRY_ACTION_SUCCESS_MESSAGES[action]);
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setActionError(entryActionErrorMessage(requestError, ENTRY_ACTION_ERROR_FALLBACKS[action]));
    } finally {
      setBusyAction(null);
    }
  }

  if (authStatus === 'loading' || (entry === null && !error)) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <LoadingState label="Загружаем запись…" />
        </div>
      </section>
    );
  }

  if (error || !entry) {
    const backLink = (
      <Link className="button button--secondary" to={user ? '/me/entries' : '/'}>
        {user ? 'К моим записям' : 'На главную'}
      </Link>
    );

    return (
      <section className="auth-page">
        <div className="auth-card">
          {errorStatus === 403 ? (
            <ForbiddenState
              title="Доступ запрещён"
              description={error ?? 'Недостаточно прав для просмотра записи.'}
              action={backLink}
            />
          ) : (
            <ErrorState
              title="Запись недоступна"
              message={error ?? 'Запись не найдена'}
              nextAction="Возможно, запись удалена или ссылка устарела. Проверьте адрес или обновите страницу."
              headingLevel={1}
              action={backLink}
              onRetry={() => setReloadToken((value) => value + 1)}
            />
          )}
        </div>
      </section>
    );
  }

  const canManage = canManageEntry(entry, user);
  const canUploadAttachments = canManage && entry.status !== 'deleted' && entry.deletedAt === null;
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

        {message ? <Alert tone="success">{message}</Alert> : null}
        {actionError ? <Alert tone="error">{actionError}</Alert> : null}

        <EntryDetailActions
          entry={entry}
          user={user}
          busyAction={busyAction}
          onAction={(action) => void handleAction(action)}
        />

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

            <EntryCopyExportPanel
              entryId={entry.id}
              title={entry.title}
              description={entry.description}
              bodyMd={entry.bodyMd}
              currentUrl={currentUrl}
            />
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
