import type { Entry } from '../database/schema';
import type { EntryActor } from './entries.types';

export function isPublicEntry(entry: Entry): boolean {
  return entry.roomId === null && entry.status === 'published' && entry.deletedAt === null;
}

export function isPublicKnowledgeEntry(entry: Entry): boolean {
  return (
    entry.roomId === null &&
    (entry.status === 'published' ||
      entry.status === 'hidden' ||
      (entry.status === 'deleted' &&
        entry.deletedFromStatus !== null &&
        entry.deletedFromStatus !== 'draft'))
  );
}

export function canViewEntry(entry: Entry, actor: EntryActor | null): boolean {
  if (isPublicEntry(entry)) {
    return true;
  }

  if (!actor) {
    return false;
  }

  if (entry.authorId === actor.id) {
    return true;
  }

  return actor.globalRole === 'admin' && isPublicKnowledgeEntry(entry);
}

export function canManageEntry(entry: Entry, actor: EntryActor): boolean {
  if (entry.authorId === actor.id) {
    return true;
  }

  return actor.globalRole === 'admin' && isPublicKnowledgeEntry(entry);
}

export function canPublishEntry(entry: Entry, actor: EntryActor): boolean {
  return entry.authorId === actor.id && entry.status === 'draft' && entry.deletedAt === null;
}
