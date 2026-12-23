import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { apiRequest } from '../api';
import { ResendEmailForm } from '../components/ResendEmailForm';

type VerificationStatus = 'checking' | 'success' | 'error';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [result, setResult] = useState<{
    token: string;
    status: 'success' | 'error';
  } | null>(null);
  const startedToken = useRef<string | null>(null);
  const status: VerificationStatus = !token
    ? 'error'
    : result?.token === token
      ? result.status
      : 'checking';

  useEffect(() => {
    if (!token || startedToken.current === token) {
      return;
    }

    startedToken.current = token;

    apiRequest<void>('/auth/email/verify', {
      method: 'POST',
      body: JSON.stringify({ token }),
    })
      .then(() => setResult({ token, status: 'success' }))
      .catch(() => setResult({ token, status: 'error' }));
  }, [token]);

  return (
    <section className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">Подтверждение email</p>

        {status === 'checking' ? (
          <>
            <h1 className="auth-title">Проверяем ссылку…</h1>
            <p className="lead">Это займёт несколько секунд.</p>
          </>
        ) : null}

        {status === 'success' ? (
          <>
            <h1 className="auth-title">Email подтверждён</h1>
            <div className="alert alert--success">
              Адрес электронной почты подтверждён. Аккаунт готов к использованию.
            </div>
            <div className="hero-actions">
              <Link className="button" to="/login">
                Войти
              </Link>
              <Link className="button button--secondary" to="/">
                На главную
              </Link>
            </div>
          </>
        ) : null}

        {status === 'error' ? (
          <>
            <h1 className="auth-title">Ссылка не сработала</h1>
            <div className="alert alert--error">
              Ссылка недействительна, уже использована или срок её действия истёк.
            </div>
            <ResendEmailForm />
            <Link className="text-link" to="/register">
              Зарегистрироваться заново
            </Link>
          </>
        ) : null}
      </div>
    </section>
  );
}
