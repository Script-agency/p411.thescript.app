import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import {
  ApiError,
  fetchPlatformSettings,
  updatePlatformSettings,
  type PlatformSettings,
  type PlatformSettingsUpdateInput,
} from '../api';
import { useAuth } from '../auth/AuthContext';
import { ErrorState, ForbiddenState, LoadingState } from '../components/states';
import { Alert } from '../ui/Alert';
import { useConfirm } from '../ui/confirm';
import { errorTitle, userErrorMessage } from '../ui/errors';

const BYTES_PER_MEGABYTE = 1024 * 1024;

type SettingsForm = {
  maxFileSizeMb: string;
  maxArchiveSizeMb: string;
  allowedExtensions: string;
  maxTagsPerEntry: string;
  maxTagLength: string;
  maxRoomParticipants: string;
  maxRoomsPerUser: string;
  restoreWindowDays: string;
  minPasswordLength: string;
};

function toForm(settings: PlatformSettings): SettingsForm {
  return {
    maxFileSizeMb: String(settings.filePolicy.maxFileSizeBytes / BYTES_PER_MEGABYTE),
    maxArchiveSizeMb: String(settings.filePolicy.maxArchiveSizeBytes / BYTES_PER_MEGABYTE),
    allowedExtensions: settings.filePolicy.allowedExtensions.join(', '),
    maxTagsPerEntry: String(settings.limits.maxTagsPerEntry),
    maxTagLength: String(settings.limits.maxTagLength),
    maxRoomParticipants: String(settings.limits.maxRoomParticipants),
    maxRoomsPerUser: String(settings.limits.maxRoomsPerUser),
    restoreWindowDays: String(settings.limits.restoreWindowDays),
    minPasswordLength: String(settings.limits.minPasswordLength),
  };
}

function settingsError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.errors?.length) {
      return `${error.errors.join(' ')} Исправьте значения и повторите сохранение.`;
    }
  }

  return userErrorMessage(error, fallback);
}

export function AdminSettingsPage() {
  const { status: authStatus, user } = useAuth();
  const confirm = useConfirm();
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [form, setForm] = useState<SettingsForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState<string | null>(null);
  const isAdmin = authStatus === 'authenticated' && user?.globalRole === 'admin';

  useEffect(() => {
    if (!isAdmin) {
      return;
    }

    let active = true;

    fetchPlatformSettings()
      .then((response) => {
        if (!active) {
          return;
        }

        setSettings(response);
        setForm(toForm(response));
        setError(null);
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }

        setError(requestError);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [isAdmin, reloadToken]);

  function retryLoad(): void {
    setError(null);
    setLoading(true);
    setReloadToken((value) => value + 1);
  }

  function updateField(field: keyof SettingsForm, value: string): void {
    setForm((current) => (current ? { ...current, [field]: value } : current));
    setMessage(null);
  }

  function revertChanges(): void {
    if (settings) {
      setForm(toForm(settings));
    }

    setError(null);
    setMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (!form) {
      return;
    }

    const allowedExtensions = form.allowedExtensions
      .split(/[\s,]+/)
      .map((extension) => extension.trim())
      .filter(Boolean);

    if (allowedExtensions.length === 0) {
      setError(new Error('Укажите хотя бы одно разрешённое расширение.'));
      return;
    }

    const payload: PlatformSettingsUpdateInput = {
      filePolicy: {
        allowedExtensions,
        maxFileSizeBytes: Math.round(Number(form.maxFileSizeMb) * BYTES_PER_MEGABYTE),
        maxArchiveSizeBytes: Math.round(Number(form.maxArchiveSizeMb) * BYTES_PER_MEGABYTE),
      },
      limits: {
        maxTagsPerEntry: Number(form.maxTagsPerEntry),
        maxTagLength: Number(form.maxTagLength),
        maxRoomParticipants: Number(form.maxRoomParticipants),
        maxRoomsPerUser: Number(form.maxRoomsPerUser),
        restoreWindowDays: Number(form.restoreWindowDays),
        minPasswordLength: Number(form.minPasswordLength),
      },
    };

    const confirmed = await confirm({
      title: 'Сохранение настроек платформы',
      message:
        'Сохранить настройки платформы? Новые лимиты применятся ко всем пользователям без перезапуска сервисов.',
      confirmLabel: 'Сохранить',
    });

    if (!confirmed) {
      return;
    }

    setSaving(true);
    setError(null);
    setMessage(null);

    try {
      const updated = await updatePlatformSettings(payload);
      setSettings(updated);
      setForm(toForm(updated));
      setMessage('Настройки сохранены.');
    } catch (requestError) {
      setError(settingsError(requestError, 'Не удалось сохранить настройки'));
    } finally {
      setSaving(false);
    }
  }

  if (authStatus === 'loading') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <LoadingState label="Проверяем сессию…" compact />
        </div>
      </section>
    );
  }

  if (authStatus === 'anonymous' || !user) {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <ForbiddenState
            title="Нужен вход"
            description="Настройки платформы доступны только после входа."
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

  if (user.globalRole !== 'admin') {
    return (
      <section className="auth-page">
        <div className="auth-card">
          <ForbiddenState
            title="Доступ запрещён"
            description="Настройки платформы доступны только администраторам."
            action={
              <Link className="button" to="/">
                На главную
              </Link>
            }
          />
        </div>
      </section>
    );
  }

  return (
    <section className="auth-page">
      <div className="auth-card auth-card--wide">
        <p className="eyebrow">Администрирование</p>
        <h1 className="auth-title">Настройки платформы</h1>
        <p className="muted">
          Лимиты файлов, тегов, комнат, восстановления записей и паролей. Изменения применяются
          сразу и записываются в журнал аудита.
        </p>

        {loading ? <LoadingState label="Загружаем настройки…" /> : null}

        {!loading && error && !form ? (
          <ErrorState
            title={errorTitle(error, 'Не удалось загрузить настройки')}
            message={settingsError(error, 'Не удалось загрузить настройки')}
            nextAction="Проверьте подключение и повторите попытку."
            onRetry={retryLoad}
          />
        ) : null}

        {form ? (
          <form className="settings-form" onSubmit={(event) => void handleSubmit(event)}>
            <section className="profile-section" aria-labelledby="settings-files-title">
              <h2 id="settings-files-title">Файлы</h2>
              <p className="muted">Ограничения загрузки и выдачи вложений.</p>

              <div className="settings-grid">
                <label className="settings-field">
                  <span>Максимальный размер файла, МБ</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={0.1}
                    required
                    value={form.maxFileSizeMb}
                    onChange={(event) => updateField('maxFileSizeMb', event.target.value)}
                  />
                  <span className="settings-hint">1–100 МБ; по умолчанию 25 МБ.</span>
                </label>

                <label className="settings-field">
                  <span>Максимальный размер архива, МБ</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={0.1}
                    required
                    value={form.maxArchiveSizeMb}
                    onChange={(event) => updateField('maxArchiveSizeMb', event.target.value)}
                  />
                  <span className="settings-hint">1–100 МБ; по умолчанию 100 МБ.</span>
                </label>

                <label className="settings-field settings-field--wide">
                  <span>Разрешённые расширения</span>
                  <textarea
                    rows={3}
                    required
                    value={form.allowedExtensions}
                    onChange={(event) => updateField('allowedExtensions', event.target.value)}
                  />
                  <span className="settings-hint">
                    Через запятую или пробел, например: .png, .jpg, .pdf, .zip. Используются только
                    поддерживаемые файловые правила.
                  </span>
                </label>
              </div>
            </section>

            <section className="profile-section" aria-labelledby="settings-limits-title">
              <h2 id="settings-limits-title">Лимиты</h2>
              <p className="muted">Ограничения контента, комнат и учётных записей.</p>

              <div className="settings-grid">
                <label className="settings-field">
                  <span>Максимум тегов на запись</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    step={1}
                    required
                    value={form.maxTagsPerEntry}
                    onChange={(event) => updateField('maxTagsPerEntry', event.target.value)}
                  />
                  <span className="settings-hint">1–50; по умолчанию 10.</span>
                </label>

                <label className="settings-field">
                  <span>Максимальная длина тега</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    step={1}
                    required
                    value={form.maxTagLength}
                    onChange={(event) => updateField('maxTagLength', event.target.value)}
                  />
                  <span className="settings-hint">1–50; по умолчанию 50.</span>
                </label>

                <label className="settings-field">
                  <span>Максимум участников комнаты</span>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    step={1}
                    required
                    value={form.maxRoomParticipants}
                    onChange={(event) => updateField('maxRoomParticipants', event.target.value)}
                  />
                  <span className="settings-hint">
                    1–1000; по умолчанию 200. Применится после реализации комнат.
                  </span>
                </label>

                <label className="settings-field">
                  <span>Максимум комнат на пользователя</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={1}
                    required
                    value={form.maxRoomsPerUser}
                    onChange={(event) => updateField('maxRoomsPerUser', event.target.value)}
                  />
                  <span className="settings-hint">
                    1–100; по умолчанию 20. Применится после реализации комнат.
                  </span>
                </label>

                <label className="settings-field">
                  <span>Срок восстановления записей, дней</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    step={1}
                    required
                    value={form.restoreWindowDays}
                    onChange={(event) => updateField('restoreWindowDays', event.target.value)}
                  />
                  <span className="settings-hint">1–365; по умолчанию 30.</span>
                </label>

                <label className="settings-field">
                  <span>Минимальная длина пароля</span>
                  <input
                    type="number"
                    min={10}
                    max={128}
                    step={1}
                    required
                    value={form.minPasswordLength}
                    onChange={(event) => updateField('minPasswordLength', event.target.value)}
                  />
                  <span className="settings-hint">10–128; по умолчанию 10.</span>
                </label>
              </div>
            </section>

            {message ? <Alert tone="success">{message}</Alert> : null}
            {error ? (
              <Alert tone="error">{settingsError(error, 'Не удалось сохранить настройки')}</Alert>
            ) : null}

            <div className="settings-actions">
              <button className="button" type="submit" disabled={saving}>
                {saving ? 'Сохраняем…' : 'Сохранить настройки'}
              </button>
              <button
                className="button button--secondary"
                type="button"
                disabled={saving}
                onClick={revertChanges}
              >
                Отменить изменения
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </section>
  );
}
