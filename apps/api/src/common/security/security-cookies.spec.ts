import { describe, expect, it } from 'vitest';

import { getRefreshCookieOptions } from './auth-cookies';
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

  it('uses a readable CSRF cookie', () => {
    expect(getCsrfCookieOptions(false)).toMatchObject({
      httpOnly: false,
      secure: false,
      sameSite: 'lax',
      path: '/',
    });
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
