export const ENTRY_TYPES = ['article', 'snippet'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

export const ENTRY_STATUSES = ['draft', 'published', 'hidden', 'deleted'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export const MAX_ENTRY_TAGS = 10;
export const MAX_ENTRY_TAGS_CEILING = 50;
export const MAX_TAG_LENGTH = 50;

export type EntryActor = {
  id: string;
  globalRole: 'user' | 'admin';
};
