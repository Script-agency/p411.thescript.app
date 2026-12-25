import { describe, expect, it } from 'vitest';

import { buildMailLink, MAIL_LINK_PATHS, resolveMailOrigin } from './mail-links';

describe('mail link builder', () => {
  it('builds verification, reset and invitation links from the first origin', () => {
    expect(
      buildMailLink('https://authority.example,http://localhost:5173', '/verify-email', 'token-1'),
    ).toBe('https://authority.example/verify-email?token=token-1');
    expect(
      buildMailLink('https://authority.example', MAIL_LINK_PATHS.password_reset, 'token-2'),
    ).toBe('https://authority.example/reset-password?token=token-2');
    expect(
      buildMailLink('https://authority.example', MAIL_LINK_PATHS.room_invitation, 'token-3'),
    ).toBe('https://authority.example/rooms/invite?token=token-3');
  });

  it('round-trips tokens with URL-special characters', () => {
    const token = 'a b+c/d=e?f&g';
    const link = buildMailLink('https://authority.example', '/verify-email', token);

    expect(new URL(link).searchParams.get('token')).toBe(token);
  });

  it('allows plain HTTP only for localhost, 127.0.0.1 and ::1', () => {
    expect(buildMailLink('http://localhost:5173', '/verify-email', 't')).toBe(
      'http://localhost:5173/verify-email?token=t',
    );
    expect(buildMailLink('http://127.0.0.1:5173', '/verify-email', 't')).toBe(
      'http://127.0.0.1:5173/verify-email?token=t',
    );
    expect(buildMailLink('http://[::1]:5173', '/verify-email', 't')).toBe(
      'http://[::1]:5173/verify-email?token=t',
    );
  });

  it('rejects non-local HTTP origins even if another origin is HTTPS', () => {
    expect(() => buildMailLink('http://authority.example', '/verify-email', 't')).toThrow(
      /HTTPS or a localhost origin/,
    );
    expect(() =>
      buildMailLink('http://authority.example,https://authority.example', '/verify-email', 't'),
    ).toThrow(/HTTPS or a localhost origin/);
  });

  it('normalizes the origin and rejects an empty WEB_ORIGIN', () => {
    expect(resolveMailOrigin(' https://authority.example/app ')).toBe('https://authority.example');
    expect(() => resolveMailOrigin(' , ')).toThrow(/empty/);
  });
});
