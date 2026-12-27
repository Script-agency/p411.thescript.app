import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { ApiError } from '../api';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../ui/Alert';
import { userErrorMessage } from '../ui/errors';

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { status, login } = useAuth();
  const resetSuccess = searchParams.get('reset') === 'success';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    if (!email.includes('@') || password.length === 0) {
      setError('Укажите email и пароль');
      return;
    }

    setSubmitting(true);

    try {
      await login(email, password);
      navigate('/');
    } catch (requestError) {
      if (requestError instanceof ApiError) {
        if (requestError.code === 'INVALID_CREDENTIALS') {
          setError('Неверный email или пароль. Проверьте раскладку клавиатуры и попробуйте снова.');
        } else if (requestError.code === 'EMAIL_NOT_VERIFIED') {
          setError('Email ещё не подтверждён. Проверьте почту и перейдите по ссылке из письма.');
        } else if (requestError.code === 'ACCOUNT_BLOCKED') {
          setError('Аккаунт заблокирован администратором. Обратитесь к администратору платформы.');
        } else {
          setError(userErrorMessage(requestError, 'Не удалось выполнить вход'));
        }
      } else {
        setError(userErrorMessage(requestError, 'Не удалось выполнить вход'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (status === 'authenticated') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <p className="eyebrow">Вход</p>
          <h1 className="auth-title">Вы уже вошли</h1>
          <p className="lead">Сессия активна. Можно вернуться на главную.</p>
          <Link className="button" to="/">
            На главную
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">Вход</p>
        <h1 className="auth-title">Войти в аккаунт</h1>
        <p className="lead">
          Введите email и пароль. Access-токен живёт 15 минут, сессия продлевается автоматически.
        </p>

        {resetSuccess ? (
          <Alert tone="success">Пароль изменён. Войдите с новым паролем.</Alert>
        ) : null}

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
            <span>Пароль</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              maxLength={200}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Ваш пароль"
            />
          </label>

          <p className="muted">
            <Link className="text-link" to="/forgot-password">
              Забыли пароль?
            </Link>
          </p>

          {error ? <Alert tone="error">{error}</Alert> : null}

          <button className="button" type="submit" disabled={submitting || status === 'loading'}>
            {submitting ? 'Входим…' : 'Войти'}
          </button>
        </form>

        <p className="muted">
          Нет аккаунта?{' '}
          <Link className="text-link" to="/register">
            Зарегистрироваться
          </Link>
        </p>
      </div>
    </section>
  );
}
