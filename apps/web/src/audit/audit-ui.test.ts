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
});
