import { HttpException } from '@nestjs/common';

export const PROBLEM_TYPE_BASE = 'https://authority.local/problems';

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  requestId: string;
  errors?: string[];
}

export interface NormalizedException {
  statusCode: number;
  code: string;
  title: string;
  detail: string;
  errors?: string[];
}

const STATUS_DEFINITIONS: Record<number, { code: string; title: string }> = {
  400: { code: 'BAD_REQUEST', title: 'Bad Request' },
  401: { code: 'UNAUTHORIZED', title: 'Unauthorized' },
  403: { code: 'FORBIDDEN', title: 'Forbidden' },
  404: { code: 'NOT_FOUND', title: 'Not Found' },
  405: { code: 'METHOD_NOT_ALLOWED', title: 'Method Not Allowed' },
  409: { code: 'CONFLICT', title: 'Conflict' },
  413: { code: 'PAYLOAD_TOO_LARGE', title: 'Payload Too Large' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', title: 'Unsupported Media Type' },
  422: { code: 'UNPROCESSABLE_ENTITY', title: 'Unprocessable Entity' },
  429: { code: 'TOO_MANY_REQUESTS', title: 'Too Many Requests' },
  500: { code: 'INTERNAL_SERVER_ERROR', title: 'Internal Server Error' },
  503: { code: 'SERVICE_UNAVAILABLE', title: 'Service Unavailable' },
};

function getStatusDefinition(statusCode: number): { code: string; title: string } {
  return (
    STATUS_DEFINITIONS[statusCode] ?? {
      code: statusCode >= 500 ? 'INTERNAL_SERVER_ERROR' : 'HTTP_ERROR',
      title: statusCode >= 500 ? 'Internal Server Error' : 'Request Failed',
    }
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function extractErrors(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const errors = value.filter((item): item is string => typeof item === 'string');
  return errors.length > 0 ? errors : undefined;
}

export function getProblemType(code: string): string {
  return `${PROBLEM_TYPE_BASE}/${code.toLowerCase().replace(/_/g, '-')}`;
}

export function normalizeException(exception: unknown): NormalizedException {
  if (!(exception instanceof HttpException)) {
    if (isRecord(exception)) {
      const statusValue = exception.status ?? exception.statusCode;

      if (typeof statusValue === 'number' && statusValue >= 400 && statusValue <= 599) {
        const definition = getStatusDefinition(statusValue);

        return {
          statusCode: statusValue,
          code: definition.code,
          title: definition.title,
          detail: definition.title,
        };
      }
    }

    return {
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      title: 'Internal Server Error',
      detail: 'An unexpected error occurred',
    };
  }

  const statusCode = exception.getStatus();
  const definition = getStatusDefinition(statusCode);
  const response = exception.getResponse();

  let code = definition.code;
  let detail = definition.title;
  let errors: string[] | undefined;

  if (typeof response === 'string') {
    detail = response;
  } else if (isRecord(response)) {
    const responseErrors = extractErrors(response.errors) ?? extractErrors(response.message);
    const message = response.message;

    if (responseErrors) {
      code = statusCode === 400 ? 'VALIDATION_ERROR' : code;
      detail = statusCode === 400 ? 'Request validation failed' : definition.title;
      errors = responseErrors;
    } else if (typeof message === 'string' && message.trim() !== '') {
      detail = message;
    } else if (typeof response.detail === 'string' && response.detail.trim() !== '') {
      detail = response.detail;
    }

    if (typeof response.code === 'string' && response.code.trim() !== '') {
      code = response.code;
    }
  }

  if (statusCode >= 500) {
    detail = definition.title;
  }

  return {
    statusCode,
    code,
    title: definition.title,
    detail,
    ...(errors ? { errors } : {}),
  };
}
