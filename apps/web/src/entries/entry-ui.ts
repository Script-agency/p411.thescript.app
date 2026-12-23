import type { EntryStatus, EntrySummary, EntryType } from '../api';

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

export function canRestoreEntry(entry: Pick<EntrySummary, 'status' | 'restoreUntil'>): boolean {
  if (entry.status !== 'deleted' || !entry.restoreUntil) {
    return false;
  }

  return new Date(entry.restoreUntil).getTime() > Date.now();
}
