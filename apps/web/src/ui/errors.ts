import { ApiError } from '../api';

export interface UserFacingError {
  title: string;
  /** Причина ошибки и что пользователю сделать дальше. Без стеков и внутренних деталей. */
  message: string;
  /** Есть ли смысл повторять запрос без изменения данных. */
  retryable: boolean;
}

function joinSentence(parts: string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (/[.!?…]$/.test(part) ? part : `${part}.`))
    .join(' ');
}

function isForbidden(error: ApiError): boolean {
  return (
    error.status === 403 ||
    error.code === 'FORBIDDEN' ||
    error.code === 'ENTRY_FORBIDDEN' ||
    error.code === 'ACCOUNT_BLOCKED'
  );
}

export function errorTitle(error: unknown, fallback = 'Не удалось выполнить действие'): string {
  if (!(error instanceof ApiError)) {
    return fallback;
  }

  if (error.status === 401 || error.code === 'UNAUTHENTICATED') {
    return 'Требуется вход';
  }

  if (isForbidden(error)) {
    return 'Доступ запрещён';
  }

  if (error.status === 404 || error.code.endsWith('_NOT_FOUND')) {
    return 'Не найдено';
  }

  if (error.status === 409) {
    return 'Конфликт данных';
  }

  if (error.status === 429 || error.code === 'RATE_LIMITED') {
    return 'Слишком много запросов';
  }

  if (
    error.status === 413 ||
    error.code === 'FILE_TOO_LARGE' ||
    /(^|_)LIMIT(_|$)/.test(error.code)
  ) {
    return 'Превышен лимит';
  }

  if (error.status >= 500) {
    return 'Ошибка сервера';
  }

  return fallback;
}

export function userErrorMessage(
  error: unknown,
  fallback = 'Не удалось выполнить действие',
): string {
  if (!(error instanceof ApiError)) {
    if (error instanceof TypeError) {
      return joinSentence([fallback, 'Проверьте подключение к сети и повторите попытку']);
    }

    if (error instanceof Error && error.message) {
      return error.message;
    }

    return joinSentence([fallback, 'Повторите попытку ещё раз']);
  }

  const details = error.errors?.length ? error.errors.join(' ') : '';

  if (error.status === 401 || error.code === 'UNAUTHENTICATED') {
    return 'Сессия истекла или требуется вход. Войдите снова и повторите действие.';
  }

  if (error.code === 'ACCOUNT_BLOCKED') {
    return 'Аккаунт заблокирован администратором. Обратитесь к администратору платформы.';
  }

  if (isForbidden(error)) {
    return 'Недостаточно прав для этого действия. Войдите под аккаунтом с подходящими правами.';
  }

  if (error.status === 404 || error.code.endsWith('_NOT_FOUND')) {
    return details || 'Объект не найден или уже удалён. Обновите страницу и повторите действие.';
  }

  if (error.status === 429 || error.code === 'RATE_LIMITED') {
    return 'Слишком много запросов. Подождите немного и повторите попытку.';
  }

  if (error.status === 413 || error.code === 'FILE_TOO_LARGE') {
    return details || 'Данные или файл слишком большие. Уменьшите размер и повторите попытку.';
  }

  if (error.status === 409) {
    return joinSentence([
      details || error.message || 'Данные уже изменились',
      'Обновите страницу и повторите действие',
    ]);
  }

  if (error.status >= 500) {
    return 'Сервер не смог выполнить операцию. Повторите попытку чуть позже.';
  }

  if (error.status === 400 || error.status === 422) {
    return joinSentence([
      details || error.message || fallback,
      'Проверьте введённые данные и повторите попытку',
    ]);
  }

  return joinSentence([details || error.message || fallback, 'Повторите попытку ещё раз']);
}

export function describeApiError(
  error: unknown,
  fallback = 'Не удалось выполнить действие',
  titleFallback?: string,
): UserFacingError {
  const retryable =
    !(error instanceof ApiError) ||
    error.status >= 500 ||
    error.status === 429 ||
    error.status === 408 ||
    error.code === 'NETWORK_ERROR';

  return {
    title: errorTitle(error, titleFallback ?? fallback),
    message: userErrorMessage(error, fallback),
    retryable,
  };
}
