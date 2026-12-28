/**
 * Escape SQL LIKE/ILIKE wildcard characters so user input is matched literally.
 * PostgreSQL uses backslash as the default LIKE escape character.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function containsLikePattern(value: string): string {
  return `%${escapeLikePattern(value)}%`;
}
