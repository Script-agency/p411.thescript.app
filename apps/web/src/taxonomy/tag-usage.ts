export type TagUsageTone = 'used' | 'unused';

function normalizeEntriesCount(count: number): number {
  return Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0;
}

function isSingular(count: number): boolean {
  return count % 10 === 1 && count % 100 !== 11;
}

function isFew(count: number): boolean {
  const mod10 = count % 10;
  const mod100 = count % 100;

  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14);
}

export function formatEntriesCount(count: number): string {
  const normalized = normalizeEntriesCount(count);
  const word = isSingular(normalized) ? 'запись' : isFew(normalized) ? 'записи' : 'записей';

  return `${normalized} ${word}`;
}

export function formatEntriesCountIn(count: number): string {
  const normalized = normalizeEntriesCount(count);
  const word = isSingular(normalized) ? 'записи' : 'записях';

  return `в ${normalized} ${word}`;
}

export function formatTagUsage(count: number): string {
  const normalized = normalizeEntriesCount(count);

  return normalized === 0 ? 'Не используется' : `Используется ${formatEntriesCountIn(normalized)}`;
}

export function tagUsageTone(count: number): TagUsageTone {
  return normalizeEntriesCount(count) > 0 ? 'used' : 'unused';
}

export interface TagUsageSubject {
  name: string;
  entriesCount: number;
}

export function buildTagDeleteConfirmation(tag: TagUsageSubject): string {
  const count = normalizeEntriesCount(tag.entriesCount);

  if (count === 0) {
    return `Удалить тег «${tag.name}»? Он не используется в записях. Действие необратимо.`;
  }

  return `Тег «${tag.name}» используется ${formatEntriesCountIn(count)}. При удалении он будет удалён из этих записей без замены. Чтобы сохранить связи, сначала объедините тег с другим (действие «Объединить»). Продолжить удаление?`;
}

export function buildTagMergeConfirmation(
  source: TagUsageSubject,
  target: TagUsageSubject,
): string {
  const sourceCount = normalizeEntriesCount(source.entriesCount);
  const targetCount = normalizeEntriesCount(target.entriesCount);
  const sourceUsage =
    sourceCount > 0 ? `используется ${formatEntriesCountIn(sourceCount)}` : 'не используется';
  const targetUsage =
    targetCount > 0 ? `используется ${formatEntriesCountIn(targetCount)}` : 'не используется';

  return `Объединить теги? Тег «${source.name}» (${sourceUsage}) будет удалён, а его записи получат тег «${target.name}» (${targetUsage}). Дубликаты тегов в записях будут устранены. Продолжить?`;
}
