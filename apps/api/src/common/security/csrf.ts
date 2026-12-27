import { randomBytes, timingSafeEqual } from 'node:crypto';

import { ForbiddenException } from '@nestjs/common';
import type { CookieOptions, Request, RequestHandler, Response } from 'express';

import { REFRESH_COOKIE_MAX_AGE_MS, REFRESH_COOKIE_NAME } from './auth-cookies';

export const CSRF_COOKIE_NAME = 'csrf_token';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function createCsrfToken(): string {
  return randomBytes(32).toString('base64url');
}

export function csrfTokensMatch(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function getCsrfCookieOptions(secure: boolean): CookieOptions {
  return {
    httpOnly: false,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
  };
}

export function requiresCsrfValidation(request: Request): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    return false;
  }

  const cookies = request.cookies as Record<string, unknown> | undefined;
  const refreshToken = cookies?.[REFRESH_COOKIE_NAME];

  return typeof refreshToken === 'string' && refreshToken.length > 0;
}

export function createCsrfMiddleware(secure: boolean): RequestHandler {
  return (request: Request, response: Response, next): void => {
    const cookies = (request.cookies ?? {}) as Record<string, unknown>;
    const cookieToken = cookies[CSRF_COOKIE_NAME];
    let csrfToken =
      typeof cookieToken === 'string' && cookieToken.length > 0 ? cookieToken : undefined;

    if (!csrfToken) {
      csrfToken = createCsrfToken();
      response.cookie(CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions(secure));
    }

    if (requiresCsrfValidation(request)) {
      const headerToken = request.get(CSRF_HEADER_NAME);

      if (!headerToken || !csrfTokensMatch(headerToken, csrfToken)) {
        // Issue a fresh readable token in the rejection response so the SPA can
        // retry a failed refresh after losing or invalidating the CSRF cookie.
        if (cookieToken) {
          response.cookie(CSRF_COOKIE_NAME, createCsrfToken(), getCsrfCookieOptions(secure));
        }

        next(
          new ForbiddenException({
            code: 'CSRF_TOKEN_INVALID',
            detail: 'CSRF token is missing or invalid',
          }),
        );
        return;
      }
    }

    next();
  };
}
