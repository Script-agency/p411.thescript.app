export const AUDIT_ACTIONS = {
  AUTH_LOGIN_SUCCEEDED: 'auth.login.succeeded',
  AUTH_LOGIN_FAILED: 'auth.login.failed',
  AUTH_LOGOUT: 'auth.logout',
  AUTH_LOGOUT_ALL: 'auth.logout_all',
  USER_BLOCKED: 'user.blocked',
  USER_UNBLOCKED: 'user.unblocked',
  USER_ROLE_CHANGED: 'user.role_changed',
  USER_SESSIONS_REVOKED: 'user.sessions_revoked',
  USER_PASSWORD_RESET_REQUESTED: 'user.password_reset_requested',
  ENTRY_ADMIN_UPDATED: 'entry.admin_updated',
  ENTRY_ADMIN_DELETED: 'entry.admin_deleted',
  ENTRY_ADMIN_RESTORED: 'entry.admin_restored',
  COMMENT_ADMIN_DELETED: 'comment.admin_deleted',
  CATEGORY_CREATED: 'category.created',
  CATEGORY_UPDATED: 'category.updated',
  CATEGORY_DELETED: 'category.deleted',
  TAG_RENAMED: 'tag.renamed',
  TAG_MERGED: 'tag.merged',
  TAG_DELETED: 'tag.deleted',
  SETTINGS_UPDATED: 'settings.updated',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];
