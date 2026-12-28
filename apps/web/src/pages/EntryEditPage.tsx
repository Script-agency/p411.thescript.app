import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { ApiError, fetchEntry, publishEntry, updateEntry, type EntryRecord } from '../api';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, ErrorState, ForbiddenState, LoadingState } from '../components/states';
import { EntryEditorForm, type EntryFormValues } from '../entries/EntryEditorForm';

export function EntryEditPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, status: authStatus } = useAuth();
  const [entry, setEntry] = useState<EntryRecord | null>(null);
  const [error, setError] = useState<{ entryId: string; message: string } | null>(null);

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
        setError({
          entryId: id,
          message:
            requestError instanceof ApiError && requestError.status === 404
              ? 'Запись не найдена или недоступна'
              : requestError instanceof ApiError
                ? requestError.message
                : 'Не удалось загрузить запись',
        });
      });

    return () => {
      active = false;
    };
  }, [authStatus, id]);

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
            description="Редактирование доступно только авторизованным пользователям."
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

  const activeError = error && error.entryId === id ? error.message : null;

  if (!activeError && (!entry || entry.id !== id)) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <LoadingState label="Загружаем запись…" compact />
        </div>
      </section>
    );
  }

  if (activeError || !entry) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <ErrorState
            title="Запись недоступна"
            message={activeError ?? 'Запись не найдена'}
            nextAction="Проверьте, что запись не удалена и у вас есть права на её просмотр."
            headingLevel={1}
            action={
              <Link className="button button--secondary" to="/me/entries">
                К моим записям
              </Link>
            }
          />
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
          <ForbiddenState
            title="Недостаточно прав"
            description="Редактировать можно только свои записи. Если запись принадлежит другому автору, попросите администратора изменить её."
            action={
              <Link className="button button--secondary" to={`/entries/${entry.id}`}>
                Открыть запись
              </Link>
            }
          />
        </div>
      </section>
    );
  }

  if (entry.status === 'deleted' || entry.deletedAt) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <EmptyState
            title="Запись удалена"
            description="Сначала восстановите запись, затем её можно будет редактировать."
            headingLevel={1}
            action={
              <Link className="button button--secondary" to={`/entries/${entry.id}`}>
                Открыть запись
              </Link>
            }
          />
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
          key={entry.id}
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
