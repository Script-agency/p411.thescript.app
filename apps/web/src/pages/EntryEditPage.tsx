import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { ApiError, fetchEntry, updateEntry, type EntryRecord, type EntryType } from '../api';
import { useAuth } from '../auth/AuthContext';
import { ENTRY_TYPE_LABELS } from '../entries/entry-ui';

export function EntryEditPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, status: authStatus } = useAuth();
  const [entry, setEntry] = useState<EntryRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (!entry) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    const type = String(formData.get('type') ?? 'article') as EntryType;
    const title = String(formData.get('title') ?? '').trim();
    const description = String(formData.get('description') ?? '').trim();
    const language = String(formData.get('language') ?? '').trim();
    const tags = String(formData.get('tags') ?? '')
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
    const bodyMd = String(formData.get('bodyMd') ?? '');

    setSaving(true);
    setFormError(null);

    try {
      await updateEntry(entry.id, {
        type,
        title,
        description,
        language: language || null,
        tags,
        bodyMd,
      });

      navigate(`/entries/${entry.id}`);
    } catch (requestError) {
      setFormError(
        requestError instanceof ApiError ? requestError.message : 'Не удалось сохранить запись',
      );
    } finally {
      setSaving(false);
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

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <Link className="text-link" to={`/entries/${entry.id}`}>
          ← К записи
        </Link>
        <p className="eyebrow">Редактирование записи</p>
        <h1 className="auth-title">Редактор записи</h1>
        <p className="muted">
          Базовый редактор ACC-05. Полноценный Markdown-редактор с предпросмотром появится в KB-02.
        </p>

        {formError ? <p className="alert alert--error">{formError}</p> : null}

        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            <span>Тип</span>
            <select name="type" defaultValue={entry.type}>
              {(Object.keys(ENTRY_TYPE_LABELS) as EntryType[]).map((type) => (
                <option key={type} value={type}>
                  {ENTRY_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>Заголовок</span>
            <input
              name="title"
              type="text"
              defaultValue={entry.title}
              required
              minLength={3}
              maxLength={200}
            />
          </label>

          <label>
            <span>Описание</span>
            <textarea
              name="description"
              defaultValue={entry.description}
              rows={3}
              maxLength={2000}
            />
          </label>

          <label>
            <span>Язык</span>
            <input name="language" type="text" defaultValue={entry.language ?? ''} maxLength={50} />
          </label>

          <label>
            <span>Теги через запятую</span>
            <input
              name="tags"
              type="text"
              defaultValue={entry.tags.map((tag) => tag.name).join(', ')}
              placeholder="javascript, nestjs"
            />
          </label>

          <label>
            <span>Содержимое (Markdown)</span>
            <textarea name="bodyMd" defaultValue={entry.bodyMd} rows={16} />
          </label>

          <p className="muted">Категорию можно изменить в полном редакторе KB-02.</p>

          <div className="entry-actions">
            <button className="button" type="submit" disabled={saving}>
              {saving ? 'Сохраняем…' : 'Сохранить'}
            </button>
            <Link className="button button--secondary" to={`/entries/${entry.id}`}>
              Отмена
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}
