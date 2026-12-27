import { describe, expect, it } from 'vitest';

import { REFRESH_COOKIE_MAX_AGE_MS, getRefreshCookieOptions } from './auth-cookies';
import { createCsrfToken, csrfTokensMatch, getCsrfCookieOptions } from './csrf';

describe('security cookies', () => {
  it('uses safe attributes for the refresh cookie', () => {
    expect(getRefreshCookieOptions(true)).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
  });

  it('keeps the CSRF cookie for the same lifetime as the refresh cookie', () => {
    expect(getCsrfCookieOptions(false)).toMatchObject({
      httpOnly: false,
      secure: false,
      sameSite: 'lax',
      path: '/',
      maxAge: REFRESH_COOKIE_MAX_AGE_MS,
    });
    expect(getRefreshCookieOptions(false).maxAge).toBe(REFRESH_COOKIE_MAX_AGE_MS);
  });

  it('generates and compares CSRF tokens', () => {
    const first = createCsrfToken();
    const second = createCsrfToken();

    expect(first).not.toBe(second);
    expect(csrfTokensMatch(first, first)).toBe(true);
    expect(csrfTokensMatch(first, second)).toBe(false);
    expect(csrfTokensMatch(first, '')).toBe(false);
  });
});
