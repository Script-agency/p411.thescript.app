import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import {
  createComment,
  deleteComment,
  fetchComments,
  updateComment,
  type CommentListResponse,
  type CommentRecord,
} from '../api';
import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { Alert } from '../ui/Alert';
import { useConfirm } from '../ui/confirm';
import { describeApiError } from '../ui/errors';
import { CommentForm } from './CommentForm';
import { EntryAuthor } from './EntryAuthor';
import { MarkdownPreview } from './MarkdownPreview';
import { formatDateTime } from './entry-ui';

const PAGE_SIZE = 10;

type CommentsSectionProps = {
  entryId: string;
  currentUserId: string | null;
  canModerate: boolean;
  allowCommenting: boolean;
};

export function CommentsSection({
  entryId,
  currentUserId,
  canModerate,
  allowCommenting,
}: CommentsSectionProps) {
  const confirm = useConfirm();
  const [data, setData] = useState<CommentListResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);

  useEffect(() => {
    let active = true;

    fetchComments(entryId, { page, pageSize: PAGE_SIZE })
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
  }, [entryId, page, reloadToken]);

  async function handleCreate(bodyMd: string): Promise<boolean> {
    setBusy(true);
    setActionError(null);

    try {
      await createComment(entryId, bodyMd);
      setFormKey((value) => value + 1);
      setReloadToken((value) => value + 1);
      return true;
    } catch (requestError) {
      setActionError(describeApiError(requestError, 'Не удалось добавить комментарий').message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdate(commentId: string, bodyMd: string): Promise<boolean> {
    setBusy(true);
    setActionError(null);

    try {
      await updateComment(commentId, bodyMd);
      setEditingId(null);
      setReloadToken((value) => value + 1);
      return true;
    } catch (requestError) {
      setActionError(describeApiError(requestError, 'Не удалось сохранить комментарий').message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(comment: CommentRecord): Promise<void> {
    const confirmed = await confirm({
      title: 'Удаление комментария',
      message: 'Удалить комментарий? Он исчезнет из обсуждения и не сможет быть восстановлен.',
      confirmLabel: 'Удалить',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    setBusy(true);
    setActionError(null);

    try {
      await deleteComment(comment.id);

      if (editingId === comment.id) {
        setEditingId(null);
      }

      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setActionError(describeApiError(requestError, 'Не удалось удалить комментарий').message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="comments-section" aria-labelledby="comments-title">
      <div className="comments-head">
        <div>
          <p className="eyebrow">Обсуждение</p>
          <h2 id="comments-title">Комментарии</h2>
        </div>
        {data ? <span className="muted">Всего: {data.pagination.total}</span> : null}
      </div>

      {error ? (
        <ErrorState
          title="Не удалось загрузить комментарии"
          message={describeApiError(error, 'Не удалось загрузить комментарии').message}
          onRetry={() => {
            setError(null);
            setReloadToken((value) => value + 1);
          }}
          compact
        />
      ) : null}
      {actionError ? <Alert tone="error">{actionError}</Alert> : null}

      {currentUserId && allowCommenting ? (
        <CommentForm
          key={formKey}
          busy={busy}
          submitLabel="Добавить комментарий"
          onSubmit={handleCreate}
        />
      ) : null}

      {!currentUserId ? (
        <p className="muted">
          <Link className="text-link" to="/login">
            Войдите
          </Link>
          , чтобы оставить комментарий.
        </p>
      ) : null}

      {!allowCommenting && currentUserId ? (
        <p className="muted">Комментирование недоступно для удалённой записи.</p>
      ) : null}

      {data === null && !error ? (
        <LoadingState label="Загружаем комментарии…" compact skeletonLines={0} />
      ) : null}

      {data && data.items.length === 0 ? (
        <EmptyState
          title="Комментариев пока нет"
          description="Поделитесь опытом или задайте вопрос — обсуждение поможет другим читателям."
          compact
        />
      ) : null}

      {data && data.items.length > 0 ? (
        <div className="comment-list">
          {data.items.map((comment) => {
            const isOwn = currentUserId === comment.authorId;
            const canDelete = isOwn || canModerate;
            const isEditing = editingId === comment.id;

            return (
              <article className="comment-item" key={comment.id}>
                <header className="comment-item-head">
                  <Link className="entry-author-link" to={`/entries?authorId=${comment.authorId}`}>
                    <EntryAuthor author={comment.author} compact />
                  </Link>
                  <span className="comment-date">
                    {formatDateTime(comment.updatedAt)}
                    {comment.updatedAt !== comment.createdAt ? ' · изменён' : ''}
                  </span>
                </header>

                {isEditing ? (
                  <CommentForm
                    key={`edit-${comment.id}`}
                    initialValue={comment.bodyMd}
                    busy={busy}
                    submitLabel="Сохранить"
                    onSubmit={(bodyMd) => handleUpdate(comment.id, bodyMd)}
                    onCancel={() => setEditingId(null)}
                  />
                ) : (
                  <>
                    <div className="comment-body">
                      <MarkdownPreview markdown={comment.bodyMd} />
                    </div>

                    {isOwn || canDelete ? (
                      <div className="entry-actions">
                        {isOwn ? (
                          <button
                            className="button button--secondary button--small"
                            type="button"
                            disabled={busy}
                            onClick={() => setEditingId(comment.id)}
                          >
                            Редактировать
                          </button>
                        ) : null}

                        {canDelete ? (
                          <button
                            className="button button--secondary button--small"
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDelete(comment)}
                          >
                            Удалить
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )}
              </article>
            );
          })}
        </div>
      ) : null}

      {data && data.pagination.totalPages > 1 ? (
        <div className="pagination">
          <span className="muted">
            {data.pagination.page} / {data.pagination.totalPages}
          </span>
          <div className="pagination-actions">
            <button
              className="button button--secondary button--small"
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              Назад
            </button>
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
      ) : null}
    </section>
  );
}
