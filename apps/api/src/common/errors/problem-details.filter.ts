import { ArgumentsHost, Catch, ExceptionFilter, Logger } from '@nestjs/common';
import * as Sentry from '@sentry/nestjs';
import type { Response } from 'express';

import { RateLimitExceededException } from '../rate-limit/rate-limit.exception';
import { REQUEST_ID_HEADER, resolveRequestId } from '../http/request-id';
import type { RequestWithContext } from '../http/request-context';
import { getProblemType, normalizeException, type ProblemDetails } from './problem-details';

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly fallbackLogger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      throw exception;
    }

    const context = host.switchToHttp();
    const request = context.getRequest<RequestWithContext>();
    const response = context.getResponse<Response>();
    const requestId = request.id ?? resolveRequestId(request, response);
    const problem = normalizeException(exception);

    response.setHeader(REQUEST_ID_HEADER, requestId);

    if (exception instanceof RateLimitExceededException) {
      response.setHeader(
        'Retry-After',
        String(Math.max(1, Math.ceil(exception.retryAfterSeconds))),
      );
    }

    const details = {
      requestId,
      code: problem.code,
      status: problem.statusCode,
      method: request.method,
      path: request.path,
    };

    if (problem.statusCode >= 500) {
      this.captureException(exception, requestId, problem.code, request);
      this.logError(request, exception, details);
    } else {
      this.logWarning(request, details);
    }

    if (response.headersSent) {
      return;
    }

    const body: ProblemDetails = {
      type: getProblemType(problem.code),
      title: problem.title,
      status: problem.statusCode,
      detail: problem.detail,
      code: problem.code,
      requestId,
      ...(problem.errors ? { errors: problem.errors } : {}),
    };

    response.status(problem.statusCode).type('application/problem+json').json(body);
  }

  private logError(
    request: RequestWithContext,
    exception: unknown,
    details: Record<string, unknown>,
  ): void {
    const error = exception instanceof Error ? exception : new Error(String(exception));
    const payload = {
      ...details,
      err: {
        name: error.name,
        message: error.message,
        stack: error.stack,
      },
    };

    if (request.log) {
      request.log.error(payload, 'Unhandled API error');
      return;
    }

    this.fallbackLogger.error(JSON.stringify(payload), error.stack, ProblemDetailsFilter.name);
  }

  private logWarning(request: RequestWithContext, details: Record<string, unknown>): void {
    if (request.log) {
      request.log.warn(details, 'API request failed');
      return;
    }

    this.fallbackLogger.warn(JSON.stringify(details), ProblemDetailsFilter.name);
  }

  private captureException(
    exception: unknown,
    requestId: string,
    code: string,
    request: RequestWithContext,
  ): void {
    if (!Sentry.isInitialized()) {
      return;
    }

    try {
      Sentry.withScope((scope) => {
        scope.setTag('requestId', requestId);
        scope.setTag('code', code);
        scope.setExtra('method', request.method);
        scope.setExtra('path', request.path);
        Sentry.captureException(exception);
      });
    } catch {
      this.fallbackLogger.warn('Sentry failed to capture an exception');
    }
  }
}
