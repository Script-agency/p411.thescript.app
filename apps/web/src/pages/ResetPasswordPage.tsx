import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { ApiError, resetPassword } from '../api';
import { useAuth } from '../auth/AuthContext';
import { usePlatformSettings } from '../settings/PlatformSettingsContext';
import { Alert } from '../ui/Alert';
import { userErrorMessage } from '../ui/errors';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { clearSession } = useAuth();
  const { limits } = usePlatformSettings();
  const minPasswordLength = limits.minPasswordLength;
  const token = searchParams.get('token');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    if (!token) {
      setError('Ссылка для сброса недействительна.');
      return;
    }

    if (password.length < minPasswordLength) {
      setError(`Пароль должен содержать не менее ${minPasswordLength} символов.`);
      return;
    }

    if (!/\p{L}/u.test(password) || !/\d/.test(password)) {
      setError('Пароль должен содержать хотя бы одну букву и одну цифру.');
      return;
    }

    if (password !== confirmation) {
      setError('Пароли не совпадают.');
      return;
    }

    setSubmitting(true);

    try {
      await resetPassword(token, password);
      clearSession();
      navigate('/login?reset=success');
    } catch (requestError) {
      if (
        requestError instanceof ApiError &&
        requestError.code === 'PASSWORD_RESET_TOKEN_INVALID'
      ) {
        setError('Ссылка недействительна или её срок действия истёк. Запросите новое письмо.');
      } else {
        setError(userErrorMessage(requestError, 'Не удалось изменить пароль'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <p className="eyebrow">Сброс пароля</p>
          <h1 className="auth-title">Ссылка не сработала</h1>
          <Alert tone="error">
            В ссылке нет токена. Запросите новое письмо для восстановления пароля.
          </Alert>
          <Link className="button" to="/forgot-password">
            Запросить новое письмо
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">Сброс пароля</p>
        <h1 className="auth-title">Новый пароль</h1>
        <p className="lead">После изменения пароля все активные сессии будут завершены.</p>

        <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
          <label>
            <span>Новый пароль</span>
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              required
              minLength={minPasswordLength}
              maxLength={200}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={`Минимум ${minPasswordLength} символов`}
            />
          </label>

          <label>
            <span>Повторите пароль</span>
            <input
              type="password"
              name="passwordConfirmation"
              autoComplete="new-password"
              required
              maxLength={200}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder="Ещё раз"
            />
          </label>

          {error ? <Alert tone="error">{error}</Alert> : null}

          <button className="button" type="submit" disabled={submitting}>
            {submitting ? 'Сохраняем…' : 'Изменить пароль'}
          </button>
        </form>

        <p className="muted">
          <Link className="text-link" to="/forgot-password">
            Запросить новую ссылку
          </Link>
        </p>
      </div>
    </section>
  );
}
