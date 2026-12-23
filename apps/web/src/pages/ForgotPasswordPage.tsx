import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { ApiError, requestPasswordReset } from '../api';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setSubmitting(true);
    setMessage(null);
    setError(null);

    try {
      await requestPasswordReset(email);
      setMessage(
        'Если аккаунт с таким email существует, мы отправили письмо со ссылкой для сброса пароля.',
      );
    } catch (requestError) {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : 'Не удалось отправить письмо. Попробуйте позже.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">Восстановление доступа</p>
        <h1 className="auth-title">Забыли пароль?</h1>
        <p className="lead">
          Укажите email аккаунта. Ссылка для установки нового пароля одноразовая и действует
          ограниченное время.
        </p>

        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            <span>Email</span>
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              maxLength={320}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
            />
          </label>

          {message ? <p className="alert alert--success">{message}</p> : null}
          {error ? <p className="alert alert--error">{error}</p> : null}

          <button className="button" type="submit" disabled={submitting}>
            {submitting ? 'Отправляем…' : 'Отправить ссылку'}
          </button>
        </form>

        <p className="muted">
          Вспомнили пароль?{' '}
          <Link className="text-link" to="/login">
            Войти
          </Link>
        </p>
      </div>
    </section>
  );
}
