import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { ApiError, fetchEntry, publishEntry, updateEntry, type EntryRecord } from '../api';
import { useAuth } from '../auth/AuthContext';
import { EntryEditorForm, type EntryFormValues } from '../entries/EntryEditorForm';

export function EntryEditPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, status: authStatus } = useAuth();
  const [entry, setEntry] = useState<EntryRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id || authStatus !== 'authenticated') {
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
  }, [authStatus, id]);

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
          <p className="lead">Редактирование доступно только авторизованным пользователям.</p>
          <Link className="button" to="/login">
            Войти
          </Link>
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
          <Link className="button" to="/me/entries">
            К моим записям
          </Link>
        </div>
      </section>
    );
  }

  const canManage = Boolean(
    user &&
    (user.id === entry.authorId ||
      (user.globalRole === 'admin' && entry.roomId === null && entry.status !== 'draft')),
  );

  if (!canManage) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <h1 className="auth-title">Недостаточно прав</h1>
          <p className="lead">Редактировать можно только свои записи.</p>
          <Link className="button" to={`/entries/${entry.id}`}>
            Открыть запись
          </Link>
        </div>
      </section>
    );
  }

  if (entry.status === 'deleted' || entry.deletedAt) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <h1 className="auth-title">Запись удалена</h1>
          <p className="lead">Сначала восстановите запись, затем её можно будет редактировать.</p>
          <Link className="button" to={`/entries/${entry.id}`}>
            Открыть запись
          </Link>
        </div>
      </section>
    );
  }

  const initialValues: EntryFormValues = {
    type: entry.type,
    title: entry.title,
    description: entry.description,
    categoryId: entry.categoryId,
    language: entry.language ?? '',
    tags: entry.tags.map((tag) => tag.name),
    bodyMd: entry.bodyMd,
  };

  async function handleSubmit(values: EntryFormValues, publish: boolean): Promise<void> {
    if (!entry) {
      return;
    }

    await updateEntry(entry.id, values);

    if (publish) {
      await publishEntry(entry.id);
    }

    navigate(`/entries/${entry.id}`);
  }

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <Link className="text-link" to={`/entries/${entry.id}`}>
          ← К записи
        </Link>
        <p className="eyebrow">Редактирование записи</p>
        <h1 className="auth-title">Редактирование</h1>

        <EntryEditorForm
          mode="edit"
          initialValues={initialValues}
          allowPublish={entry.status === 'draft'}
          onSubmit={handleSubmit}
          onCancelPath={`/entries/${entry.id}`}
        />
      </div>
    </section>
  );
}
