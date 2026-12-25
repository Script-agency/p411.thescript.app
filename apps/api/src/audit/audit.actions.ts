export const AUDIT_ACTIONS = {
  USER_BLOCKED: 'user.blocked',
  USER_UNBLOCKED: 'user.unblocked',
  USER_ROLE_CHANGED: 'user.role_changed',
  USER_SESSIONS_REVOKED: 'user.sessions_revoked',
  USER_PASSWORD_RESET_REQUESTED: 'user.password_reset_requested',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];
