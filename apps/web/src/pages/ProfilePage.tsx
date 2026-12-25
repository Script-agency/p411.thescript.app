import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { ApiError, apiRequest, updateProfile, uploadAvatar } from '../api';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeProvider';
import { THEME_OPTIONS, normalizeThemePreference } from '../theme/theme';

export function ProfilePage() {
  const { user, status, updateUser } = useAuth();
  const { preference } = useTheme();
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [avatarMessage, setAvatarMessage] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setProfileError(null);
    setProfileMessage(null);

    const formData = new FormData(event.currentTarget);
    const displayName = String(formData.get('displayName') ?? '').trim();
    const jobTitle = String(formData.get('jobTitle') ?? '').trim();
    const stack = String(formData.get('stack') ?? '').trim();
    const theme = normalizeThemePreference(formData.get('theme'));

    setSavingProfile(true);

    try {
      const updated = await updateProfile({ displayName, jobTitle, stack, theme });

      updateUser(updated);
      setProfileMessage('Профиль сохранён.');
    } catch (requestError) {
      setProfileError(
        requestError instanceof ApiError ? requestError.message : 'Не удалось сохранить профиль',
      );
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setAvatarError(null);
    setAvatarMessage(null);

    if (!avatarFile) {
      setAvatarError('Выберите изображение для аватара.');
      return;
    }

    if (avatarFile.size > 2 * 1024 * 1024) {
      setAvatarError('Файл больше 2 MB.');
      return;
    }

    setUploadingAvatar(true);

    try {
      const updated = await uploadAvatar(avatarFile);
      updateUser(updated);
      setAvatarMessage('Аватар обновлён.');
      setAvatarFile(null);

      if (avatarInputRef.current) {
        avatarInputRef.current.value = '';
      }
    } catch (requestError) {
      setAvatarError(
        requestError instanceof ApiError ? requestError.message : 'Не удалось загрузить аватар',
      );
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setPasswordError(null);
    setPasswordMessage(null);

    const form = event.currentTarget;
    const formData = new FormData(form);
    const currentPassword = String(formData.get('currentPassword') ?? '');
    const newPassword = String(formData.get('newPassword') ?? '');
    const confirmation = String(formData.get('newPasswordConfirmation') ?? '');

    if (newPassword.length < 10) {
      setPasswordError('Новый пароль должен содержать не менее 10 символов.');
      return;
    }

    if (!/\p{L}/u.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordError('Пароль должен содержать хотя бы одну букву и одну цифру.');
      return;
    }

    if (newPassword !== confirmation) {
      setPasswordError('Новые пароли не совпадают.');
      return;
    }

    setSavingPassword(true);

    try {
      await apiRequest<void>('/auth/password/change', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      form.reset();
      setPasswordMessage('Пароль изменён. Другие сессии завершены.');
    } catch (requestError) {
      setPasswordError(
        requestError instanceof ApiError ? requestError.message : 'Не удалось изменить пароль',
      );
    } finally {
      setSavingPassword(false);
    }
  }

  if (status === 'loading') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <p className="muted">Проверяем сессию…</p>
        </div>
      </section>
    );
  }

  if (status === 'anonymous' || !user) {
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

  const currentTheme = normalizeThemePreference(preference);

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <p className="eyebrow">Профиль и настройки</p>
        <h1 className="auth-title">{user.displayName}</h1>
        <p className="muted">{user.email}</p>

        <section className="profile-section" aria-labelledby="profile-avatar-title">
          <h2 id="profile-avatar-title">Аватар</h2>
          <div className="profile-avatar-row">
            {user.avatarUrl ? (
              <img className="profile-avatar" src={user.avatarUrl} alt="Аватар пользователя" />
            ) : (
              <div className="profile-avatar profile-avatar--fallback" aria-hidden="true">
                {user.displayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <form className="avatar-form" onSubmit={(event) => void handleAvatarSubmit(event)}>
              <input
                ref={avatarInputRef}
                type="file"
                name="avatar"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => setAvatarFile(event.target.files?.[0] ?? null)}
              />
              <p className="muted">JPEG, PNG или WebP, не более 2 MB.</p>
              <button className="button button--secondary" type="submit" disabled={uploadingAvatar}>
                {uploadingAvatar ? 'Загружаем…' : 'Загрузить аватар'}
              </button>
            </form>
          </div>
          {avatarMessage ? <p className="alert alert--success">{avatarMessage}</p> : null}
          {avatarError ? <p className="alert alert--error">{avatarError}</p> : null}
        </section>

        <section className="profile-section" aria-labelledby="profile-main-title">
          <h2 id="profile-main-title">Профиль</h2>
          <form className="auth-form" onSubmit={(event) => void handleProfileSubmit(event)}>
            <label>
              <span>Отображаемое имя</span>
              <input
                type="text"
                name="displayName"
                defaultValue={user.displayName}
                required
                minLength={2}
                maxLength={100}
              />
            </label>

            <label>
              <span>Должность</span>
              <input
                type="text"
                name="jobTitle"
                defaultValue={user.jobTitle ?? ''}
                maxLength={120}
              />
            </label>

            <label>
              <span>Стек</span>
              <input type="text" name="stack" defaultValue={user.stack ?? ''} maxLength={200} />
            </label>

            <label>
              <span>Тема</span>
              <select name="theme" key={currentTheme} defaultValue={currentTheme}>
                {THEME_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            {profileMessage ? <p className="alert alert--success">{profileMessage}</p> : null}
            {profileError ? <p className="alert alert--error">{profileError}</p> : null}

            <button className="button" type="submit" disabled={savingProfile}>
              {savingProfile ? 'Сохраняем…' : 'Сохранить профиль'}
            </button>
          </form>
        </section>

        <section className="profile-section" aria-labelledby="profile-security-title">
          <h2 id="profile-security-title">Безопасность</h2>
          <form className="auth-form" onSubmit={(event) => void handlePasswordSubmit(event)}>
            <label>
              <span>Текущий пароль</span>
              <input
                type="password"
                name="currentPassword"
                autoComplete="current-password"
                required
                maxLength={200}
              />
            </label>

            <label>
              <span>Новый пароль</span>
              <input
                type="password"
                name="newPassword"
                autoComplete="new-password"
                required
                minLength={10}
                maxLength={200}
              />
            </label>

            <label>
              <span>Повторите новый пароль</span>
              <input
                type="password"
                name="newPasswordConfirmation"
                autoComplete="new-password"
                required
                maxLength={200}
              />
            </label>

            {passwordMessage ? <p className="alert alert--success">{passwordMessage}</p> : null}
            {passwordError ? <p className="alert alert--error">{passwordError}</p> : null}

            <button className="button" type="submit" disabled={savingPassword}>
              {savingPassword ? 'Сохраняем…' : 'Изменить пароль'}
            </button>
          </form>
        </section>

        <section className="profile-section" aria-labelledby="profile-notifications-title">
          <h2 id="profile-notifications-title">Уведомления</h2>
          <p className="muted">Настройки уведомлений появятся в задаче NTF-03.</p>
        </section>
      </div>
    </section>
  );
}
