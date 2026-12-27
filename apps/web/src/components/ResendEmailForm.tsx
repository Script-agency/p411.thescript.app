import { useState, type FormEvent } from 'react';

import { apiRequest } from '../api';
import { Alert } from '../ui/Alert';
import { userErrorMessage } from '../ui/errors';

interface ResendEmailFormProps {
  initialEmail?: string;
}

export function ResendEmailForm({ initialEmail = '' }: ResendEmailFormProps) {
  const [email, setEmail] = useState(initialEmail);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSubmitting(true);
    setMessage(null);
    setError(null);

    try {
      await apiRequest<void>('/auth/email/resend', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setMessage('Если аккаунт существует и email ещё не подтверждён, письмо отправлено.');
    } catch (requestError) {
      setError(userErrorMessage(requestError, 'Не удалось отправить письмо'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="resend-form" onSubmit={(event) => void handleSubmit(event)}>
      <p className="muted">Не получили письмо? Запросите новое.</p>
      <div className="inline-form">
        <label className="sr-only" htmlFor="resend-email">
          Email для повторной отправки
        </label>
        <input
          id="resend-email"
          type="email"
          name="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="name@example.com"
        />
        <button className="button button--secondary" type="submit" disabled={submitting}>
          {submitting ? 'Отправляем…' : 'Отправить ещё раз'}
        </button>
      </div>
      {message ? <Alert tone="success">{message}</Alert> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
    </form>
  );
}
