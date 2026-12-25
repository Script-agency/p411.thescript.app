import { describe, expect, it } from 'vitest';

import { formatAuditAction, KNOWN_AUDIT_ACTIONS } from './audit-ui';

describe('formatAuditAction', () => {
  it('returns a Russian label for a known action', () => {
    expect(formatAuditAction('user.blocked')).toBe('Блокировка пользователя');
  });

  it('falls back to the raw action for an unknown action', () => {
    expect(formatAuditAction('custom.event')).toBe('custom.event');
  });

  it('contains unique action identifiers', () => {
    expect(new Set(KNOWN_AUDIT_ACTIONS).size).toBe(KNOWN_AUDIT_ACTIONS.length);
  });

  it.each([
    ['category.created', 'Создание категории'],
    ['category.updated', 'Изменение категории'],
    ['category.deleted', 'Удаление категории'],
    ['tag.renamed', 'Переименование тега'],
    ['tag.merged', 'Объединение тегов'],
    ['tag.deleted', 'Удаление тега'],
  ])('labels taxonomy action %s', (action, expected) => {
    expect(formatAuditAction(action)).toBe(expected);
  });

  it.each([
    ['entry.published', 'Публикация записи'],
    ['entry.unpublished', 'Снятие записи с публикации'],
    ['entry.deleted', 'Удаление записи'],
    ['entry.restored', 'Восстановление записи'],
    ['entry.admin_hidden', 'Скрытие записи администратором'],
    ['entry.admin_unhidden', 'Восстановление скрытой записи администратором'],
    ['entry.purged', 'Окончательное удаление записи'],
  ])('labels entry lifecycle action %s', (action, expected) => {
    expect(formatAuditAction(action)).toBe(expected);
  });
});
