import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { apiRequest, ApiError } from '../api';
import { ResendEmailForm } from '../components/ResendEmailForm';
import { usePlatformSettings } from '../settings/PlatformSettingsContext';
import { Alert } from '../ui/Alert';
import { userErrorMessage } from '../ui/errors';

interface RegisterResponse {
  message: string;
}

export function RegisterPage() {
  const { limits } = usePlatformSettings();
  const minPasswordLength = limits.minPasswordLength;
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    if (!email.includes('@')) {
      setError('Укажите корректный email');
      return;
    }

    if (displayName.trim().length < 2) {
      setError('Имя должно содержать не менее 2 символов');
      return;
    }

    if (password.length < minPasswordLength) {
      setError(`Пароль должен содержать не менее ${minPasswordLength} символов`);
      return;
    }

    if (!/\p{L}/u.test(password) || !/\d/.test(password)) {
      setError('Пароль должен содержать хотя бы одну букву и одну цифру');
      return;
    }

    setSubmitting(true);

    try {
      await apiRequest<RegisterResponse>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, displayName, password }),
      });
      setRegisteredEmail(email);
      setPassword('');
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.code === 'EMAIL_ALREADY_REGISTERED') {
        setError('Этот email уже зарегистрирован. Войдите или восстановите пароль.');
      } else {
        setError(userErrorMessage(requestError, 'Не удалось создать аккаунт'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (registeredEmail) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <p className="eyebrow">Шаг 1 из 2</p>
          <h1 className="auth-title">Проверьте почту</h1>
          <p className="lead">
            Мы отправили письмо с подтверждением на <strong>{registeredEmail}</strong>. Ссылка
            одноразовая и действует ограниченное время.
          </p>
          <Alert tone="success">
            Аккаунт создан. Подтвердите email, чтобы завершить регистрацию.
          </Alert>
          <ResendEmailForm initialEmail={registeredEmail} />
          <Link className="text-link" to="/">
            Вернуться на главную
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">Регистрация</p>
        <h1 className="auth-title">Создать аккаунт</h1>
        <p className="lead">
          Пароль должен содержать не менее {minPasswordLength} символов, включая букву и цифру.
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

          <label>
            <span>Отображаемое имя</span>
            <input
              type="text"
              name="displayName"
              autoComplete="nickname"
              required
              minLength={2}
              maxLength={100}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Как к вам обращаться"
            />
          </label>

          <label>
            <span>Пароль</span>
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

          {error ? <Alert tone="error">{error}</Alert> : null}

          <button className="button" type="submit" disabled={submitting}>
            {submitting ? 'Создаём аккаунт…' : 'Зарегистрироваться'}
          </button>
        </form>

        <p className="muted">
          Уже есть аккаунт?{' '}
          <Link className="text-link" to="/login">
            Войти
          </Link>
        </p>
      </div>
    </section>
  );
}
