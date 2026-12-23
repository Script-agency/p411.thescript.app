import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { apiRequest, ApiError, type AuthUser } from '../api';
import { useAuth } from '../auth/AuthContext';

export function ProfilePage() {
  const { status } = useAuth();
  const [profile, setProfile] = useState<AuthUser | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status !== 'authenticated') {
      return;
    }

    let active = true;

    void apiRequest<AuthUser>('/me')
      .then((user) => {
        if (active) {
          setProfile(user);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof ApiError
              ? requestError.message
              : 'Не удалось загрузить профиль',
          );
        }
      });

    return () => {
      active = false;
    };
  }, [status]);

  if (status === 'loading') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <p className="muted">Проверяем сессию…</p>
        </div>
      </section>
    );
  }

  if (status === 'anonymous') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <h1 className="auth-title">Нужен вход</h1>
          <p className="lead">Профиль доступен только после входа.</p>
          <Link className="button" to="/login">
            Войти
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">Профиль</p>
        <h1 className="auth-title">{profile?.displayName ?? 'Загрузка…'}</h1>
        {error ? <p className="alert alert--error">{error}</p> : null}
        {profile ? (
          <dl className="profile-list">
            <div>
              <dt>Email</dt>
              <dd>{profile.email}</dd>
            </div>
            <div>
              <dt>Роль</dt>
              <dd>{profile.globalRole}</dd>
            </div>
            <div>
              <dt>Email подтверждён</dt>
              <dd>{profile.emailVerifiedAt ? 'да' : 'нет'}</dd>
            </div>
            <div>
              <dt>Последний вход</dt>
              <dd>{profile.lastLoginAt ?? '—'}</dd>
            </div>
          </dl>
        ) : null}
      </div>
    </section>
  );
}
