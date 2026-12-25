import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import type { EntryActionActor } from '../entries/entry-ui';
import {
  EntryCopyExportPanel,
  EntryDetailActions,
  entryActionConfirmation,
  type EntryDetailActionEntry,
  type EntryLifecycleAction,
} from './EntryDetailPage';

const author: EntryActionActor = { id: 'author-1', globalRole: 'user' };
const adminAuthor: EntryActionActor = { id: 'author-1', globalRole: 'admin' };
const admin: EntryActionActor = { id: 'admin-1', globalRole: 'admin' };
const otherUser: EntryActionActor = { id: 'user-2', globalRole: 'user' };

const future = new Date(Date.now() + 60_000).toISOString();
const past = new Date(Date.now() - 60_000).toISOString();

function actionEntry(overrides: Partial<EntryDetailActionEntry> = {}): EntryDetailActionEntry {
  return {
    id: 'entry-1',
    title: 'Запись',
    authorId: 'author-1',
    status: 'published',
    deletedAt: null,
    roomId: null,
    restoreUntil: null,
    ...overrides,
  };
}

function renderActions(
  entry: EntryDetailActionEntry,
  user: EntryActionActor | null,
  busyAction: EntryLifecycleAction | null = null,
): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <EntryDetailActions
        entry={entry}
        user={user}
        busyAction={busyAction}
        onAction={() => undefined}
      />
    </MemoryRouter>,
  );
}

describe('EntryDetailActions', () => {
  it('offers the author publish, edit and delete on a draft', () => {
    const html = renderActions(actionEntry({ status: 'draft' }), author);

    expect(html).toContain('Опубликовать');
    expect(html).toContain('Редактировать');
    expect(html).toContain('Удалить');
    expect(html).not.toContain('Снять с публикации');
    expect(html).not.toContain('Скрыть');
    expect(html).not.toContain('Вернуть в публикацию');
    expect(html).not.toContain('Восстановить');
  });

  it('offers the author unpublish, edit and delete on a published entry', () => {
    const html = renderActions(actionEntry(), author);

    expect(html).toContain('Снять с публикации');
    expect(html).toContain('Редактировать');
    expect(html).toContain('Удалить');
    expect(html).not.toContain('Опубликовать');
    expect(html).not.toContain('Скрыть');
    expect(html).not.toContain('Вернуть в публикацию');
    expect(html).not.toContain('Восстановить');
  });

  it('does not offer publication to the author of a hidden entry', () => {
    const html = renderActions(actionEntry({ status: 'hidden' }), author);

    expect(html).not.toContain('Опубликовать');
    expect(html).not.toContain('Снять с публикации');
    expect(html).not.toContain('Скрыть');
    expect(html).not.toContain('Вернуть в публикацию');
    expect(html).not.toContain('Восстановить');
    expect(html).toContain('Редактировать');
    expect(html).toContain('Удалить');
  });

  it('offers an administrator hide, edit and delete on a published entry', () => {
    const html = renderActions(actionEntry(), admin);

    expect(html).toContain('Скрыть');
    expect(html).toContain('Редактировать');
    expect(html).toContain('Удалить');
    expect(html).not.toContain('Опубликовать');
    expect(html).not.toContain('Снять с публикации');
    expect(html).not.toContain('Вернуть в публикацию');
    expect(html).not.toContain('Восстановить');
  });

  it('offers an administrator unhide, edit and delete on a hidden entry', () => {
    const html = renderActions(actionEntry({ status: 'hidden' }), admin);

    expect(html).toContain('Вернуть в публикацию');
    expect(html).toContain('Редактировать');
    expect(html).toContain('Удалить');
    expect(html).not.toContain('Опубликовать');
    expect(html).not.toContain('Снять с публикации');
    expect(html).not.toContain('Скрыть');
    expect(html).not.toContain('Восстановить');
  });

  it('does not let an administrator manage somebody else draft', () => {
    const html = renderActions(actionEntry({ status: 'draft' }), admin);

    expect(html).not.toContain('Опубликовать');
    expect(html).not.toContain('Снять с публикации');
    expect(html).not.toContain('Скрыть');
    expect(html).not.toContain('Вернуть в публикацию');
    expect(html).not.toContain('Редактировать');
    expect(html).not.toContain('Удалить');
    expect(html).not.toContain('Восстановить');
  });

  it('does not offer hide or unhide for room entries', () => {
    const adminHtml = renderActions(actionEntry({ roomId: 'room-1' }), admin);
    const authorHtml = renderActions(actionEntry({ roomId: 'room-1' }), author);

    expect(adminHtml).not.toContain('Скрыть');
    expect(adminHtml).not.toContain('Вернуть в публикацию');
    expect(authorHtml).toContain('Снять с публикации');
    expect(authorHtml).not.toContain('Скрыть');
    expect(authorHtml).not.toContain('Вернуть в публикацию');
  });

  it('lets an administrator who is the author both unpublish and hide a published entry', () => {
    const html = renderActions(actionEntry(), adminAuthor);

    expect(html).toContain('Снять с публикации');
    expect(html).toContain('Скрыть');
  });

  it('only offers restore for a deleted entry inside the restore window', () => {
    const html = renderActions(actionEntry({ status: 'deleted', restoreUntil: future }), author);

    expect(html).toContain('Восстановить');
    expect(html).not.toContain('Срок восстановления истёк');
    expect(html).not.toContain('Редактировать');
    expect(html).not.toContain('Удалить');
    expect(html).not.toContain('Опубликовать');
    expect(html).not.toContain('Снять с публикации');
    expect(html).not.toContain('Скрыть');
    expect(html).not.toContain('Вернуть в публикацию');
  });

  it('shows the expiry note instead of restore when the window has passed', () => {
    const html = renderActions(actionEntry({ status: 'deleted', restoreUntil: past }), author);

    expect(html).toContain('Срок восстановления истёк');
    expect(html).not.toContain('Восстановить');
    expect(html).not.toContain('Редактировать');
    expect(html).not.toContain('Удалить');
  });

  it('lets an administrator restore a deleted public entry', () => {
    const html = renderActions(actionEntry({ status: 'deleted', restoreUntil: future }), admin);

    expect(html).toContain('Восстановить');
    expect(html).not.toContain('Редактировать');
    expect(html).not.toContain('Удалить');
  });

  it('renders no lifecycle actions for guests and unrelated users', () => {
    for (const actor of [null, otherUser] as const) {
      const html = renderActions(actionEntry(), actor);
      expect(html).not.toContain('Опубликовать');
      expect(html).not.toContain('Снять с публикации');
      expect(html).not.toContain('Скрыть');
      expect(html).not.toContain('Вернуть в публикацию');
      expect(html).not.toContain('Редактировать');
      expect(html).not.toContain('Удалить');
      expect(html).not.toContain('Восстановить');
    }
  });

  it('disables every action and shows only the pending label for the active request', () => {
    const html = renderActions(actionEntry(), author, 'unpublish');

    expect(html).toContain('Снимаем с публикации…');
    expect(html).not.toContain('Удаляем…');
    expect(html).toContain('Редактировать');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-disabled="true"');
    expect(html.match(/disabled=""/g)?.length).toBe(2);
  });
});

describe('EntryCopyExportPanel', () => {
  it('combines copy actions with the Markdown download button', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <EntryCopyExportPanel
          entryId="entry-1"
          title="Заголовок записи"
          description="Описание записи"
          bodyMd="# Текст записи"
          currentUrl="http://localhost:5173/entries/entry-1"
        />
      </MemoryRouter>,
    );

    expect(html).toContain('Копирование и экспорт');
    expect(html).toContain('Копировать заголовок');
    expect(html).toContain('Копировать описание');
    expect(html).toContain('Копировать Markdown');
    expect(html).toContain('Копировать ссылку');
    expect(html).toContain('Скачать Markdown');
  });
});

describe('entryActionConfirmation', () => {
  it('asks for confirmation before unpublish, hide, unhide and delete', () => {
    expect(entryActionConfirmation('unpublish', { title: 'Запись' })).toContain(
      'Снять запись «Запись» с публикации?',
    );
    expect(entryActionConfirmation('hide', { title: 'Запись' })).toContain(
      'Скрыть запись «Запись»?',
    );
    expect(entryActionConfirmation('unhide', { title: 'Запись' })).toContain(
      'Вернуть запись «Запись» в публикацию?',
    );
    expect(entryActionConfirmation('delete', { title: 'Запись' })).toBe('Удалить запись «Запись»?');
  });

  it('keeps publish and restore without an extra confirmation', () => {
    expect(entryActionConfirmation('publish', { title: 'Запись' })).toBeNull();
    expect(entryActionConfirmation('restore', { title: 'Запись' })).toBeNull();
  });
});
