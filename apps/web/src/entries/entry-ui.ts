import { ApiError, type EntryStatus, type EntrySummary, type EntryType } from '../api';

export const ENTRY_STATUS_LABELS: Record<EntryStatus, string> = {
  draft: 'Черновик',
  published: 'Опубликована',
  hidden: 'Скрыта',
  deleted: 'Удалена',
};

export const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  article: 'Статья',
  snippet: 'Фрагмент кода',
};

export const ENTRY_NOT_FOUND_MESSAGE = 'Запись не найдена или недоступна';

export interface EntryActionActor {
  id: string;
  globalRole: 'user' | 'admin';
}

type EntryLifecycleFields = Pick<EntrySummary, 'authorId' | 'status' | 'deletedAt' | 'roomId'>;

export function formatDateTime(value: string | null): string {
  if (!value) {
    return '—';
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '—';
  }

  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function isEntryAuthor(
  entry: Pick<EntrySummary, 'authorId'>,
  actor: EntryActionActor | null,
): boolean {
  return Boolean(actor && actor.id === entry.authorId);
}

export function canManageEntry(
  entry: EntryLifecycleFields,
  actor: EntryActionActor | null,
): boolean {
  if (!actor) {
    return false;
  }

  if (actor.id === entry.authorId) {
    return true;
  }

  return actor.globalRole === 'admin' && entry.roomId === null && entry.status !== 'draft';
}

export function canPublishEntry(
  entry: EntryLifecycleFields,
  actor: EntryActionActor | null,
): boolean {
  return isEntryAuthor(entry, actor) && entry.status === 'draft' && entry.deletedAt === null;
}

export function canUnpublishEntry(
  entry: EntryLifecycleFields,
  actor: EntryActionActor | null,
): boolean {
  return isEntryAuthor(entry, actor) && entry.status === 'published' && entry.deletedAt === null;
}

export function canHideEntry(entry: EntryLifecycleFields, actor: EntryActionActor | null): boolean {
  return Boolean(
    actor && actor.globalRole === 'admin' && entry.roomId === null && entry.status === 'published',
  );
}

export function canUnhideEntry(
  entry: EntryLifecycleFields,
  actor: EntryActionActor | null,
): boolean {
  return Boolean(
    actor && actor.globalRole === 'admin' && entry.roomId === null && entry.status === 'hidden',
  );
}

export function canRestoreEntry(entry: Pick<EntrySummary, 'status' | 'restoreUntil'>): boolean {
  if (entry.status !== 'deleted' || !entry.restoreUntil) {
    return false;
  }

  return new Date(entry.restoreUntil).getTime() > Date.now();
}

const ENTRY_ACTION_ERROR_MESSAGES: Record<string, string> = {
  ENTRY_NOT_PUBLISHABLE:
    'Скрытую запись нельзя опубликовать от имени автора. Вернуть её в публикацию может только администратор.',
  ENTRY_NOT_PUBLISHED: 'Снять с публикации можно только опубликованную запись.',
  ENTRY_NOT_HIDEABLE: 'Скрыть можно только опубликованную запись.',
  ENTRY_NOT_HIDDEN: 'Запись не находится в скрытых.',
  ENTRY_NOT_DELETED: 'Запись не находится в удалённых.',
  ENTRY_DELETED: 'Запись удалена — доступно только восстановление.',
  ENTRY_RESTORE_WINDOW_EXPIRED: 'Срок восстановления истёк — запись удалена окончательно.',
};

function isForbiddenError(error: ApiError): boolean {
  return error.status === 403 || error.code === 'FORBIDDEN' || error.code === 'ENTRY_FORBIDDEN';
}

export function entryLoadErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return 'Не удалось загрузить запись';
  }

  if (error.status === 404 || error.code === 'ENTRY_NOT_FOUND') {
    return ENTRY_NOT_FOUND_MESSAGE;
  }

  if (isForbiddenError(error)) {
    return 'Недостаточно прав для просмотра записи.';
  }

  if (error.errors?.length) {
    return error.errors.join(' ');
  }

  return error.message || 'Не удалось загрузить запись';
}

export function entryActionErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) {
    return fallback;
  }

  if (error.status === 404 || error.code === 'ENTRY_NOT_FOUND') {
    return ENTRY_NOT_FOUND_MESSAGE;
  }

  if (isForbiddenError(error)) {
    return 'Недостаточно прав для этого действия.';
  }

  const mapped = ENTRY_ACTION_ERROR_MESSAGES[error.code];

  if (mapped) {
    return mapped;
  }

  if (error.errors?.length) {
    return error.errors.join(' ');
  }

  return error.message || fallback;
}
