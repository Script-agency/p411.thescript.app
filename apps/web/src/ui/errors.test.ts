import { describe, expect, it } from 'vitest';

import { ApiError } from '../api';
import { describeApiError, errorTitle, userErrorMessage } from './errors';

describe('ui/errors', () => {
  it('maps 401, 403 and 404 to a reason and a next action without internal details', () => {
    const unauthorized = userErrorMessage(new ApiError(401, 'UNAUTHENTICATED', 'jwt expired'));
    expect(unauthorized).toContain('Войдите снова');
    expect(unauthorized).not.toContain('jwt');

    const forbidden = userErrorMessage(new ApiError(403, 'FORBIDDEN', 'policy denied'));
    expect(forbidden).toContain('Недостаточно прав');
    expect(forbidden).toContain('Войдите под аккаунтом');
    expect(forbidden).not.toContain('policy denied');

    const notFound = userErrorMessage(new ApiError(404, 'ENTRY_NOT_FOUND', 'not found'));
    expect(notFound).toContain('Обновите страницу');
    expect(notFound).not.toContain('not found');
  });

  it('maps rate limiting, limit exceeded and server errors', () => {
    const rateLimited = userErrorMessage(new ApiError(429, 'RATE_LIMITED', 'too many'));
    expect(rateLimited).toContain('Слишком много запросов');
    expect(rateLimited).toContain('повторите попытку');

    const tooLarge = userErrorMessage(new ApiError(413, 'FILE_TOO_LARGE', 'too large'));
    expect(tooLarge).toContain('слишком большие');
    expect(tooLarge).toContain('Уменьшите размер');

    const server = userErrorMessage(new ApiError(500, 'INTERNAL_ERROR', 'stack trace: secret'));
    expect(server).toContain('Сервер не смог выполнить операцию');
    expect(server).not.toContain('stack trace');
    expect(server).not.toContain('secret');
  });

  it('returns friendly titles by status and code', () => {
    expect(errorTitle(new ApiError(401, 'UNAUTHENTICATED', 'x'))).toBe('Требуется вход');
    expect(errorTitle(new ApiError(403, 'FORBIDDEN', 'x'))).toBe('Доступ запрещён');
    expect(errorTitle(new ApiError(404, 'ENTRY_NOT_FOUND', 'x'))).toBe('Не найдено');
    expect(errorTitle(new ApiError(409, 'CONFLICT', 'x'))).toBe('Конфликт данных');
    expect(errorTitle(new ApiError(413, 'FILE_TOO_LARGE', 'x'))).toBe('Превышен лимит');
    expect(errorTitle(new ApiError(429, 'RATE_LIMITED', 'x'))).toBe('Слишком много запросов');
    expect(errorTitle(new ApiError(502, 'BAD_GATEWAY', 'x'))).toBe('Ошибка сервера');
    expect(errorTitle(null, 'Своя ошибка')).toBe('Своя ошибка');
  });

  it('handles validation details, network errors and client errors', () => {
    const validation = userErrorMessage(
      new ApiError(400, 'VALIDATION_ERROR', 'bad', ['Email обязателен.', 'Пароль короткий.']),
    );
    expect(validation).toContain('Email обязателен. Пароль короткий.');
    expect(validation).toContain('Проверьте введённые данные');

    const network = userErrorMessage(
      new TypeError('Failed to fetch'),
      'Не удалось загрузить данные',
    );
    expect(network).toContain('Не удалось загрузить данные');
    expect(network).toContain('Проверьте подключение к сети');

    expect(userErrorMessage(new Error('Файл больше 2 MB.'))).toBe('Файл больше 2 MB.');
  });

  it('describes retryable errors for error states', () => {
    expect(
      describeApiError(new ApiError(500, 'INTERNAL_ERROR', 'fail'), 'Не удалось'),
    ).toMatchObject({
      title: 'Ошибка сервера',
      retryable: true,
    });
    expect(describeApiError(new ApiError(403, 'FORBIDDEN', 'fail'), 'Не удалось')).toMatchObject({
      title: 'Доступ запрещён',
      retryable: false,
    });
    expect(describeApiError(new TypeError('Failed to fetch'), 'Не удалось').retryable).toBe(true);
  });
});
