import { BadRequestException, HttpException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { normalizeException } from './problem-details';

describe('normalizeException', () => {
  it('maps an unknown error to a generic 500 response', () => {
    expect(normalizeException(new Error('secret internal details'))).toEqual({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      title: 'Internal Server Error',
      detail: 'An unexpected error occurred',
    });
  });

  it('maps a not-found exception', () => {
    const result = normalizeException(new NotFoundException('Entry not found'));

    expect(result).toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
      title: 'Not Found',
      detail: 'Entry not found',
    });
  });

  it('maps validation messages to a validation error', () => {
    const result = normalizeException(
      new BadRequestException(['name must be a string', 'email must be an email']),
    );

    expect(result).toEqual({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      title: 'Bad Request',
      detail: 'Request validation failed',
      errors: ['name must be a string', 'email must be an email'],
    });
  });

  it('uses a custom exception code', () => {
    const result = normalizeException(new HttpException({ code: 'ENTRY_CONFLICT' }, 409));

    expect(result).toMatchObject({
      statusCode: 409,
      code: 'ENTRY_CONFLICT',
      title: 'Conflict',
    });
  });

  it('does not expose internal details for 5xx errors', () => {
    const result = normalizeException(new HttpException('database password leaked', 503));

    expect(result).toEqual({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      title: 'Service Unavailable',
      detail: 'Service Unavailable',
    });
  });
});
