import { useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { createEntry, publishEntry, updateEntry, type EntryCreateInput } from '../api';
import { useAuth } from '../auth/AuthContext';
import { ForbiddenState, LoadingState } from '../components/states';
import { EntryEditorForm, type EntryFormValues } from '../entries/EntryEditorForm';

const INITIAL_VALUES: EntryFormValues = {
  type: 'article',
  title: '',
  description: '',
  categoryId: null,
  language: '',
  tags: [],
  bodyMd: '',
};

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function EntryCreatePage() {
  const navigate = useNavigate();
  const { status: authStatus } = useAuth();
  const idempotencyKeyRef = useRef(createIdempotencyKey());
  const createdEntryIdRef = useRef<string | null>(null);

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
            description="Создавать записи могут только авторизованные пользователи."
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

  async function handleSubmit(values: EntryFormValues, publish: boolean): Promise<void> {
    let entryId = createdEntryIdRef.current;

    if (entryId) {
      await updateEntry(entryId, values);
    } else {
      const created = await createEntry(values as EntryCreateInput, idempotencyKeyRef.current);
      entryId = created.id;
      createdEntryIdRef.current = entryId;
    }

    if (publish) {
      await publishEntry(entryId);
    }

    idempotencyKeyRef.current = createIdempotencyKey();
    createdEntryIdRef.current = null;
    navigate(`/entries/${entryId}`);
  }

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <p className="eyebrow">Новая запись</p>
        <h1 className="auth-title">Создание записи</h1>
        <p className="muted">
          Заполните основные поля и сохраните черновик или опубликуйте запись.
        </p>

        <EntryEditorForm
          mode="create"
          initialValues={INITIAL_VALUES}
          allowPublish
          onSubmit={handleSubmit}
          onCancelPath="/me/entries"
        />
      </div>
    </section>
  );
}
