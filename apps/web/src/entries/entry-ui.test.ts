import { describe, expect, it } from 'vitest';

import { ApiError, type EntryStatus } from '../api';
import {
  canHideEntry,
  canManageEntry,
  canPublishEntry,
  canRestoreEntry,
  canUnhideEntry,
  canUnpublishEntry,
  ENTRY_NOT_FOUND_MESSAGE,
  entryActionErrorMessage,
  entryLoadErrorMessage,
  isEntryAuthor,
  type EntryActionActor,
} from './entry-ui';

const author: EntryActionActor = { id: 'author-1', globalRole: 'user' };
const adminAuthor: EntryActionActor = { id: 'author-1', globalRole: 'admin' };
const admin: EntryActionActor = { id: 'admin-1', globalRole: 'admin' };
const otherUser: EntryActionActor = { id: 'user-2', globalRole: 'user' };

interface EntryFields {
  authorId: string;
  status: EntryStatus;
  deletedAt: string | null;
  roomId: string | null;
  restoreUntil: string | null;
}

function entry(overrides: Partial<EntryFields> = {}): EntryFields {
  return {
    authorId: 'author-1',
    status: 'published',
    deletedAt: null,
    roomId: null,
    restoreUntil: null,
    ...overrides,
  };
}

const future = new Date(Date.now() + 60_000).toISOString();
const past = new Date(Date.now() - 60_000).toISOString();

describe('isEntryAuthor', () => {
  it('matches the author id only', () => {
    expect(isEntryAuthor(entry(), author)).toBe(true);
    expect(isEntryAuthor(entry(), admin)).toBe(false);
    expect(isEntryAuthor(entry(), null)).toBe(false);
  });
});

describe('canManageEntry', () => {
  it('lets the author manage their entries in every status and room', () => {
    for (const status of ['draft', 'published', 'hidden', 'deleted'] as EntryStatus[]) {
      expect(canManageEntry(entry({ status, roomId: 'room-1' }), author)).toBe(true);
    }
  });

  it('lets an administrator manage public knowledge entries only', () => {
    expect(canManageEntry(entry(), admin)).toBe(true);
    expect(canManageEntry(entry({ status: 'hidden' }), admin)).toBe(true);
    expect(canManageEntry(entry({ status: 'deleted' }), admin)).toBe(true);
    expect(canManageEntry(entry({ status: 'draft' }), admin)).toBe(false);
    expect(canManageEntry(entry({ roomId: 'room-1' }), admin)).toBe(false);
  });

  it('rejects other users and guests', () => {
    expect(canManageEntry(entry(), otherUser)).toBe(false);
    expect(canManageEntry(entry(), null)).toBe(false);
  });
});

describe('canPublishEntry', () => {
  it('allows the author to publish a draft that is not deleted', () => {
    expect(canPublishEntry(entry({ status: 'draft' }), author)).toBe(true);
    expect(canPublishEntry(entry({ status: 'draft' }), adminAuthor)).toBe(true);
  });

  it('does not publish hidden, published or deleted entries', () => {
    expect(canPublishEntry(entry({ status: 'hidden' }), author)).toBe(false);
    expect(canPublishEntry(entry({ status: 'published' }), author)).toBe(false);
    expect(canPublishEntry(entry({ status: 'deleted', deletedAt: past }), author)).toBe(false);
    expect(canPublishEntry(entry({ status: 'draft', deletedAt: past }), author)).toBe(false);
  });

  it('does not let other users or administrators publish a draft', () => {
    expect(canPublishEntry(entry({ status: 'draft' }), otherUser)).toBe(false);
    expect(canPublishEntry(entry({ status: 'draft' }), admin)).toBe(false);
    expect(canPublishEntry(entry({ status: 'draft' }), null)).toBe(false);
  });
});

describe('canUnpublishEntry', () => {
  it('allows the author to unpublish a published entry that is not deleted', () => {
    expect(canUnpublishEntry(entry({ status: 'published' }), author)).toBe(true);
    expect(canUnpublishEntry(entry({ status: 'published' }), adminAuthor)).toBe(true);
  });

  it('does not offer unpublish for other statuses or deleted entries', () => {
    expect(canUnpublishEntry(entry({ status: 'draft' }), author)).toBe(false);
    expect(canUnpublishEntry(entry({ status: 'hidden' }), author)).toBe(false);
    expect(canUnpublishEntry(entry({ status: 'deleted' }), author)).toBe(false);
    expect(canUnpublishEntry(entry({ status: 'published', deletedAt: past }), author)).toBe(false);
  });

  it('does not let other users or administrators unpublish somebody else entry', () => {
    expect(canUnpublishEntry(entry({ status: 'published' }), otherUser)).toBe(false);
    expect(canUnpublishEntry(entry({ status: 'published' }), admin)).toBe(false);
    expect(canUnpublishEntry(entry({ status: 'published' }), null)).toBe(false);
  });
});

describe('canHideEntry', () => {
  it('lets an administrator hide a published global entry', () => {
    expect(canHideEntry(entry({ status: 'published' }), admin)).toBe(true);
    expect(canHideEntry(entry({ status: 'published' }), adminAuthor)).toBe(true);
  });

  it('does not hide non-published, deleted or room entries', () => {
    expect(canHideEntry(entry({ status: 'hidden' }), admin)).toBe(false);
    expect(canHideEntry(entry({ status: 'draft' }), admin)).toBe(false);
    expect(canHideEntry(entry({ status: 'deleted' }), admin)).toBe(false);
    expect(canHideEntry(entry({ status: 'published', roomId: 'room-1' }), admin)).toBe(false);
  });

  it('does not let regular users or guests hide entries', () => {
    expect(canHideEntry(entry({ status: 'published' }), author)).toBe(false);
    expect(canHideEntry(entry({ status: 'published' }), otherUser)).toBe(false);
    expect(canHideEntry(entry({ status: 'published' }), null)).toBe(false);
  });
});

describe('canUnhideEntry', () => {
  it('lets an administrator restore a hidden global entry to publication', () => {
    expect(canUnhideEntry(entry({ status: 'hidden' }), admin)).toBe(true);
    expect(canUnhideEntry(entry({ status: 'hidden' }), adminAuthor)).toBe(true);
  });

  it('does not offer unhide for non-hidden or room entries', () => {
    expect(canUnhideEntry(entry({ status: 'published' }), admin)).toBe(false);
    expect(canUnhideEntry(entry({ status: 'draft' }), admin)).toBe(false);
    expect(canUnhideEntry(entry({ status: 'deleted' }), admin)).toBe(false);
    expect(canUnhideEntry(entry({ status: 'hidden', roomId: 'room-1' }), admin)).toBe(false);
  });

  it('does not let the author or guests restore a hidden entry', () => {
    expect(canUnhideEntry(entry({ status: 'hidden' }), author)).toBe(false);
    expect(canUnhideEntry(entry({ status: 'hidden' }), otherUser)).toBe(false);
    expect(canUnhideEntry(entry({ status: 'hidden' }), null)).toBe(false);
  });
});

describe('canRestoreEntry', () => {
  it('restores only deleted entries within the restore window', () => {
    expect(canRestoreEntry({ status: 'deleted', restoreUntil: future })).toBe(true);
    expect(canRestoreEntry({ status: 'deleted', restoreUntil: past })).toBe(false);
    expect(canRestoreEntry({ status: 'deleted', restoreUntil: null })).toBe(false);
    expect(canRestoreEntry({ status: 'published', restoreUntil: future })).toBe(false);
    expect(canRestoreEntry({ status: 'hidden', restoreUntil: future })).toBe(false);
  });
});

describe('entryLoadErrorMessage', () => {
  it('hides details of missing or inaccessible entries', () => {
    const error = new ApiError(404, 'ENTRY_NOT_FOUND', 'Entry not found');

    expect(entryLoadErrorMessage(error)).toBe(ENTRY_NOT_FOUND_MESSAGE);
    expect(entryLoadErrorMessage(error)).not.toContain('Entry not found');
  });

  it('maps forbidden responses to a generic permission message', () => {
    expect(entryLoadErrorMessage(new ApiError(403, 'FORBIDDEN', 'Insufficient permissions'))).toBe(
      'Недостаточно прав для просмотра записи.',
    );
    expect(entryLoadErrorMessage(new ApiError(403, 'ENTRY_FORBIDDEN', 'Forbidden'))).toBe(
      'Недостаточно прав для просмотра записи.',
    );
  });

  it('joins validation errors and falls back for unknown errors', () => {
    const validation = new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed', [
      'id must be a UUID',
    ]);

    expect(entryLoadErrorMessage(validation)).toBe('id must be a UUID');
    expect(entryLoadErrorMessage(new Error('network down'))).toBe('Не удалось загрузить запись');
  });
});

describe('entryActionErrorMessage', () => {
  it('hides details of missing entries and forbidden actions', () => {
    const notFound = entryActionErrorMessage(
      new ApiError(404, 'ENTRY_NOT_FOUND', 'Entry not found'),
      'fallback',
    );
    const forbidden = entryActionErrorMessage(
      new ApiError(403, 'FORBIDDEN', 'Insufficient permissions'),
      'fallback',
    );

    expect(notFound).toBe(ENTRY_NOT_FOUND_MESSAGE);
    expect(notFound).not.toContain('Entry not found');
    expect(forbidden).toBe('Недостаточно прав для этого действия.');
  });

  it.each([
    ['ENTRY_NOT_PUBLISHABLE', 'Скрытую запись нельзя опубликовать'],
    ['ENTRY_NOT_PUBLISHED', 'Снять с публикации можно только опубликованную запись'],
    ['ENTRY_NOT_HIDEABLE', 'Скрыть можно только опубликованную запись'],
    ['ENTRY_NOT_HIDDEN', 'Запись не находится в скрытых'],
    ['ENTRY_NOT_DELETED', 'Запись не находится в удалённых'],
    ['ENTRY_DELETED', 'Запись удалена — доступно только восстановление'],
    ['ENTRY_RESTORE_WINDOW_EXPIRED', 'Срок восстановления истёк'],
  ])('maps %s to a clear Russian message', (code, expected) => {
    expect(
      entryActionErrorMessage(new ApiError(409, code, 'Backend detail'), 'fallback'),
    ).toContain(expected);
  });

  it('uses validation errors, backend detail and fallback when needed', () => {
    expect(
      entryActionErrorMessage(
        new ApiError(400, 'VALIDATION_ERROR', 'Request validation failed', ['bad field']),
        'fallback',
      ),
    ).toBe('bad field');
    expect(
      entryActionErrorMessage(new ApiError(500, 'SOMETHING_ELSE', 'Backend detail'), 'fallback'),
    ).toBe('Backend detail');
    expect(entryActionErrorMessage(new Error('network down'), 'fallback')).toBe('fallback');
  });
});
