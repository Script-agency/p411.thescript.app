import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import {
  deleteTag,
  fetchAdminTags,
  mergeTags,
  renameTag,
  type AdminTag,
  type AdminTagListResponse,
  type TagRenameInput,
} from '../api';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, ErrorState, ForbiddenState, LoadingState } from '../components/states';
import { tagErrorMessage } from '../taxonomy/errors';
import { Alert } from '../ui/Alert';
import { useConfirm } from '../ui/confirm';
import {
  buildTagDeleteConfirmation,
  buildTagMergeConfirmation,
  formatEntriesCount,
  formatTagUsage,
  tagUsageTone,
} from '../taxonomy/tag-usage';

const TAG_LIST_LIMIT = 200;
const MAX_TAG_LENGTH = 50;

export function AdminTagsPage() {
  const { status: authStatus, user } = useAuth();
  const confirm = useConfirm();
  const [data, setData] = useState<AdminTagListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [renamingTagId, setRenamingTagId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState('');
  const [renameSlug, setRenameSlug] = useState('');
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formMessage, setFormMessage] = useState<string | null>(null);
  const formPanelRef = useRef<HTMLElement>(null);
  const renameNameInputRef = useRef<HTMLInputElement>(null);
  const mergeTargetSelectRef = useRef<HTMLSelectElement>(null);
  const isAdmin = authStatus === 'authenticated' && user?.globalRole === 'admin';
  const tags = data?.items ?? [];
  const renamingTag = renamingTagId ? (tags.find((tag) => tag.id === renamingTagId) ?? null) : null;
  const mergeSource = mergeSourceId ? (tags.find((tag) => tag.id === mergeSourceId) ?? null) : null;
  const mergeTarget = mergeTargetId ? (tags.find((tag) => tag.id === mergeTargetId) ?? null) : null;
  const isRenaming = renamingTag !== null;
  const rowsBusy = loading || saving || busyId !== null;
  const mergeHint = loading
    ? 'Загружаем теги…'
    : tags.length < 2
      ? 'Для объединения нужно минимум два тега — измените или сбросьте поиск.'
      : 'Записи источника будут перенесены на выбранный тег.';
  const listSummary = data
    ? `${query ? `По запросу «${query}» найдено` : 'Показано'} тегов: ${tags.length}.${
        tags.length >= TAG_LIST_LIMIT
          ? ' Достигнут лимит 200 — уточните запрос, чтобы увидеть остальные.'
          : ''
      }`
    : loadError
      ? 'Не удалось загрузить список тегов.'
      : 'Загружаем список тегов…';

  useEffect(() => {
    if (!isAdmin) {
      return;
    }

    let active = true;

    fetchAdminTags({ q: query || undefined, limit: TAG_LIST_LIMIT })
      .then((response) => {
        if (!active) {
          return;
        }

        setData(response);
        setLoadError(null);
        setRenamingTagId((current) =>
          current && response.items.some((item) => item.id === current) ? current : null,
        );
        setMergeSourceId((current) =>
          current && response.items.some((item) => item.id === current) ? current : '',
        );
        setMergeTargetId((current) =>
          current && response.items.some((item) => item.id === current) ? current : '',
        );
      })
      .catch((requestError: unknown) => {
        if (!active) {
          return;
        }

        setData(null);
        setLoadError(tagErrorMessage(requestError, 'Не удалось загрузить теги'));
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [isAdmin, query, reloadToken]);

  function retryLoad(): void {
    setLoadError(null);
    setLoading(true);
    setReloadToken((value) => value + 1);
  }

  function revealForm(): void {
    formPanelRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  function focusAfterRender(target: 'name' | 'target'): void {
    window.requestAnimationFrame(() => {
      if (target === 'name') {
        renameNameInputRef.current?.focus();
        return;
      }

      mergeTargetSelectRef.current?.focus();
    });
  }

  function handleSearch(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    setLoading(true);
    setLoadError(null);
    setError(null);
    setMessage(null);
    setFormError(null);
    setFormMessage(null);
    setQuery(queryInput.trim());
    setReloadToken((value) => value + 1);
  }

  function resetSearch(): void {
    setQueryInput('');
    setQuery('');
    setLoading(true);
    setLoadError(null);
    setError(null);
    setMessage(null);
    setFormError(null);
    setFormMessage(null);
    setReloadToken((value) => value + 1);
  }

  function startRename(tag: AdminTag): void {
    setRenamingTagId(tag.id);
    setRenameName(tag.name);
    setRenameSlug(tag.slug);
    setMergeSourceId('');
    setMergeTargetId('');
    setFormError(null);
    setFormMessage(null);
    setError(null);
    setMessage(null);
    revealForm();
    focusAfterRender('name');
  }

  function cancelRename(): void {
    setRenamingTagId(null);
    setRenameName('');
    setRenameSlug('');
    setFormError(null);
    setFormMessage(null);
    revealForm();
    focusAfterRender('target');
  }

  function startMerge(tag: AdminTag): void {
    setRenamingTagId(null);
    setRenameName('');
    setRenameSlug('');
    setMergeSourceId(tag.id);
    setMergeTargetId('');
    setFormError(null);
    setFormMessage(null);
    setError(null);
    setMessage(null);
    revealForm();
    focusAfterRender('target');
  }

  function clearMergeSelection(): void {
    setMergeSourceId('');
    setMergeTargetId('');
    setFormError(null);
    setFormMessage(null);
  }

  function swapMergeSelection(): void {
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) {
      return;
    }

    setMergeSourceId(mergeTargetId);
    setMergeTargetId(mergeSourceId);
    setFormError(null);
    setFormMessage(null);
  }

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (saving || loading) {
      return;
    }

    if (!renamingTag) {
      setFormError('Выберите тег для переименования.');
      return;
    }

    const name = renameName.trim();
    const slug = renameSlug.trim();

    if (!name) {
      setFormError('Укажите название тега.');
      return;
    }

    if (name.length > MAX_TAG_LENGTH) {
      setFormError('Название тега не должно превышать 50 символов.');
      return;
    }

    if (slug.length > MAX_TAG_LENGTH) {
      setFormError('Slug не должен превышать 50 символов.');
      return;
    }

    const payload: TagRenameInput = { name };

    if (slug) {
      payload.slug = slug;
    }

    setSaving(true);
    setFormError(null);
    setFormMessage(null);
    setError(null);
    setMessage(null);

    try {
      const updated = await renameTag(renamingTag.id, payload);
      setRenameName(updated.name);
      setRenameSlug(updated.slug);
      setFormMessage(`Тег переименован: «${updated.name}» (slug: ${updated.slug}).`);
      setLoading(true);
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setFormError(tagErrorMessage(requestError, 'Не удалось переименовать тег'));
    } finally {
      setSaving(false);
    }
  }

  async function handleMergeSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (saving || loading) {
      return;
    }

    if (!mergeSource || !mergeTarget) {
      setFormError('Выберите тег-источник и тег-назначение.');
      return;
    }

    if (mergeSource.id === mergeTarget.id) {
      setFormError('Нельзя объединить тег с самим собой. Выберите другой тег-назначение.');
      return;
    }

    const confirmed = await confirm({
      title: 'Объединение тегов',
      message: buildTagMergeConfirmation(mergeSource, mergeTarget),
      confirmLabel: 'Объединить',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    setSaving(true);
    setFormError(null);
    setFormMessage(null);
    setError(null);
    setMessage(null);

    try {
      await mergeTags({ sourceTagId: mergeSource.id, targetTagId: mergeTarget.id });
      setFormMessage(
        `Тег «${mergeSource.name}» объединён с «${mergeTarget.name}». Записи перенесены на «${mergeTarget.name}».`,
      );
      setMergeSourceId('');
      setMergeTargetId('');
      setLoading(true);
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setFormError(tagErrorMessage(requestError, 'Не удалось объединить теги'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(tag: AdminTag): Promise<void> {
    if (saving || loading || busyId !== null) {
      return;
    }

    const confirmed = await confirm({
      title: 'Удаление тега',
      message: buildTagDeleteConfirmation(tag),
      confirmLabel: 'Удалить',
      tone: 'danger',
    });

    if (!confirmed) {
      return;
    }

    setBusyId(tag.id);
    setError(null);
    setMessage(null);
    setFormError(null);
    setFormMessage(null);

    try {
      await deleteTag(tag.id);
      setMessage(`Тег «${tag.name}» удалён.`);

      if (renamingTagId === tag.id) {
        setRenamingTagId(null);
        setRenameName('');
        setRenameSlug('');
      }

      if (mergeSourceId === tag.id) {
        setMergeSourceId('');
      }

      if (mergeTargetId === tag.id) {
        setMergeTargetId('');
      }

      setLoading(true);
      setReloadToken((value) => value + 1);
    } catch (requestError) {
      setError(tagErrorMessage(requestError, 'Не удалось удалить тег'));
    } finally {
      setBusyId(null);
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
            description="Управление тегами доступно только после входа."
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
            description="Управление тегами доступно только администраторам платформы."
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
      <div className="auth-card auth-card--wide taxonomy-card">
        <p className="eyebrow">Администрирование</p>
        <h1 className="auth-title">Теги</h1>
        <p className="muted">
          Поиск, переименование, объединение и удаление тегов. Объединение переносит записи на
          целевой тег; удаление используемого тега отвязывает его от записей. Изменения записываются
          в журнал аудита.
        </p>

        <form className="admin-toolbar" onSubmit={handleSearch}>
          <label className="filter-control admin-search">
            <span>Поиск по тегам</span>
            <input
              type="search"
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder="Название или slug"
              maxLength={MAX_TAG_LENGTH}
            />
          </label>

          <div className="admin-toolbar-actions">
            <button className="button button--small" type="submit">
              Найти
            </button>
            <button
              className="button button--secondary button--small"
              type="button"
              onClick={resetSearch}
            >
              Сбросить
            </button>
          </div>
        </form>

        {message ? <Alert tone="success">{message}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}

        <div className="taxonomy-layout">
          <section className="taxonomy-panel" aria-labelledby="tag-list-title">
            <div className="taxonomy-panel-head">
              <div>
                <h2 id="tag-list-title">Список тегов</h2>
                <p className="muted">{listSummary}</p>
              </div>
            </div>

            {loading && data !== null ? (
              <LoadingState label="Обновляем список…" compact skeletonLines={0} />
            ) : null}

            {data === null ? (
              loadError ? (
                <div className="taxonomy-feedback">
                  <ErrorState
                    title="Не удалось загрузить теги"
                    message={loadError}
                    nextAction="Проверьте подключение и повторите попытку."
                    onRetry={retryLoad}
                    compact
                  />
                </div>
              ) : loading ? (
                <LoadingState label="Загружаем теги…" compact skeletonLines={0} />
              ) : null
            ) : data.items.length === 0 ? (
              <EmptyState
                title={query ? 'Теги не найдены' : 'Тегов пока нет'}
                description={
                  query
                    ? 'Измените поисковый запрос или сбросьте его.'
                    : 'Теги появятся после добавления к записям.'
                }
                action={
                  query ? (
                    <button
                      className="button button--secondary button--small"
                      type="button"
                      onClick={resetSearch}
                    >
                      Сбросить поиск
                    </button>
                  ) : undefined
                }
                compact
              />
            ) : (
              <div className="admin-table-wrap taxonomy-table-wrap">
                <table className="admin-table taxonomy-table" aria-busy={rowsBusy}>
                  <thead>
                    <tr>
                      <th scope="col">Тег</th>
                      <th scope="col">Записей</th>
                      <th scope="col">Действия</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tags.map((tag) => {
                      const isBusy = busyId === tag.id;
                      const actionDisabled = loading || saving || busyId !== null;
                      const usageTone = tagUsageTone(tag.entriesCount);

                      return (
                        <tr key={tag.id}>
                          <td>
                            <div className="taxonomy-tag-cell">
                              <strong>{tag.name}</strong>
                              <code className="taxonomy-slug">/{tag.slug}</code>
                            </div>
                          </td>
                          <td>
                            <span
                              className={`usage-badge usage-badge--${usageTone}`}
                              title={formatTagUsage(tag.entriesCount)}
                            >
                              {formatEntriesCount(tag.entriesCount)}
                            </span>
                          </td>
                          <td>
                            <div className="admin-actions taxonomy-row-actions">
                              <button
                                className="button button--secondary button--small"
                                type="button"
                                disabled={actionDisabled}
                                aria-label={`Переименовать тег ${tag.name}`}
                                onClick={() => startRename(tag)}
                              >
                                Переименовать
                              </button>
                              <button
                                className="button button--secondary button--small"
                                type="button"
                                disabled={actionDisabled || tags.length < 2}
                                title={
                                  tags.length < 2
                                    ? 'Для объединения нужно минимум два тега в списке'
                                    : undefined
                                }
                                aria-label={`Объединить тег ${tag.name} с другим`}
                                onClick={() => startMerge(tag)}
                              >
                                Объединить
                              </button>
                              <button
                                className="button button--danger button--small"
                                type="button"
                                disabled={actionDisabled}
                                aria-label={`Удалить тег ${tag.name}`}
                                onClick={() => void handleDelete(tag)}
                              >
                                {isBusy ? 'Удаляем…' : 'Удалить'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <aside
            className="taxonomy-form-panel"
            ref={formPanelRef}
            aria-labelledby="tag-form-title"
          >
            {isRenaming && renamingTag ? (
              <>
                <h2 id="tag-form-title">Переименование тега «{renamingTag.name}»</h2>
                <p className="muted taxonomy-form-description">
                  Измените название и slug. Если очистить slug, он будет сформирован из нового
                  названия.
                </p>
              </>
            ) : (
              <>
                <h2 id="tag-form-title">Объединение тегов</h2>
                <p className="muted taxonomy-form-description">
                  Записи исходного тега получат тег-назначение, исходный тег будет удалён. Дубликаты
                  связей устраняются автоматически.
                </p>
              </>
            )}

            <div className="taxonomy-feedback" aria-live="polite">
              {formMessage ? <Alert tone="success">{formMessage}</Alert> : null}
              {formError ? <Alert tone="error">{formError}</Alert> : null}
            </div>

            {isRenaming && renamingTag ? (
              <form
                className="taxonomy-form"
                onSubmit={(event) => void handleRenameSubmit(event)}
                noValidate
              >
                <label className="settings-field">
                  <span>Название</span>
                  <input
                    ref={renameNameInputRef}
                    type="text"
                    name="tagName"
                    required
                    maxLength={MAX_TAG_LENGTH}
                    value={renameName}
                    disabled={saving}
                    placeholder="Например, javascript"
                    onChange={(event) => {
                      setRenameName(event.target.value);
                      setFormError(null);
                      setFormMessage(null);
                    }}
                  />
                  <span className="settings-hint">
                    Обязательное поле, до 50 символов. Тег приводится к нижнему регистру.
                  </span>
                </label>

                <label className="settings-field">
                  <span>Slug</span>
                  <input
                    type="text"
                    name="tagSlug"
                    maxLength={MAX_TAG_LENGTH}
                    value={renameSlug}
                    disabled={saving}
                    placeholder="javascript"
                    onChange={(event) => {
                      setRenameSlug(event.target.value);
                      setFormError(null);
                      setFormMessage(null);
                    }}
                  />
                  <span className="settings-hint">
                    Если оставить поле пустым, slug будет сформирован из названия.
                  </span>
                </label>

                <div className="taxonomy-form-actions">
                  <button className="button" type="submit" disabled={saving || loading}>
                    {saving ? 'Сохраняем…' : 'Сохранить изменения'}
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={saving}
                    onClick={cancelRename}
                  >
                    Отмена
                  </button>
                </div>
              </form>
            ) : (
              <form
                className="taxonomy-form"
                onSubmit={(event) => void handleMergeSubmit(event)}
                noValidate
              >
                <label className="settings-field">
                  <span>Тег-источник (будет удалён)</span>
                  <select
                    name="mergeSource"
                    value={mergeSource ? mergeSourceId : ''}
                    disabled={saving || loading || tags.length < 2}
                    onChange={(event) => {
                      setMergeSourceId(event.target.value);
                      setFormError(null);
                      setFormMessage(null);
                    }}
                  >
                    <option value="">Выберите тег</option>
                    {tags.map((tag) => (
                      <option key={tag.id} value={tag.id} disabled={tag.id === mergeTargetId}>
                        {tag.name} — {formatEntriesCount(tag.entriesCount)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="settings-field">
                  <span>Тег-назначение (останется)</span>
                  <select
                    ref={mergeTargetSelectRef}
                    name="mergeTarget"
                    value={mergeTarget ? mergeTargetId : ''}
                    disabled={saving || loading || tags.length < 2}
                    onChange={(event) => {
                      setMergeTargetId(event.target.value);
                      setFormError(null);
                      setFormMessage(null);
                    }}
                  >
                    <option value="">Выберите тег</option>
                    {tags.map((tag) => (
                      <option key={tag.id} value={tag.id} disabled={tag.id === mergeSourceId}>
                        {tag.name} — {formatEntriesCount(tag.entriesCount)}
                      </option>
                    ))}
                  </select>
                  <span className="settings-hint">
                    Доступны теги из текущего списка (до 200). {mergeHint}
                  </span>
                </label>

                <div className="taxonomy-form-actions">
                  <button
                    className="button"
                    type="submit"
                    disabled={saving || loading || tags.length < 2}
                  >
                    {saving ? 'Объединяем…' : 'Объединить теги'}
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={saving || !mergeSource || !mergeTarget}
                    onClick={swapMergeSelection}
                  >
                    Поменять местами
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={saving || (!mergeSource && !mergeTarget)}
                    onClick={clearMergeSelection}
                  >
                    Сбросить выбор
                  </button>
                </div>
              </form>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
}
