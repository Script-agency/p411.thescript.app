export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'auth.login.succeeded': 'Вход',
  'auth.login.failed': 'Неудачный вход',
  'auth.logout': 'Выход',
  'auth.logout_all': 'Выход со всех устройств',
  'user.blocked': 'Блокировка пользователя',
  'user.unblocked': 'Разблокировка пользователя',
  'user.role_changed': 'Изменение роли',
  'user.sessions_revoked': 'Отзыв сессий',
  'user.password_reset_requested': 'Запрос сброса пароля',
  'entry.admin_updated': 'Изменение записи администратором',
  'entry.admin_deleted': 'Удаление записи администратором',
  'entry.admin_restored': 'Восстановление записи администратором',
  'entry.published': 'Публикация записи',
  'entry.unpublished': 'Снятие записи с публикации',
  'entry.deleted': 'Удаление записи',
  'entry.restored': 'Восстановление записи',
  'entry.admin_hidden': 'Скрытие записи администратором',
  'entry.admin_unhidden': 'Восстановление скрытой записи администратором',
  'entry.purged': 'Окончательное удаление записи',
  'comment.admin_deleted': 'Удаление комментария администратором',
  'settings.updated': 'Изменение настроек платформы',
  'category.created': 'Создание категории',
  'category.updated': 'Изменение категории',
  'category.deleted': 'Удаление категории',
  'tag.renamed': 'Переименование тега',
  'tag.merged': 'Объединение тегов',
  'tag.deleted': 'Удаление тега',
};

export const KNOWN_AUDIT_ACTIONS = Object.keys(AUDIT_ACTION_LABELS);

export function formatAuditAction(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}
