import { describe, expect, it } from 'vitest';

import { sanitizeMailError } from './mail-redaction';

describe('sanitizeMailError', () => {
  it('removes known secrets echoed by the provider', () => {
    const sanitized = sanitizeMailError(
      new Error('SMTP failed while sending RAW-SECRET-TOKEN to the user'),
      { secrets: ['RAW-SECRET-TOKEN'] },
    );

    expect(sanitized).not.toContain('RAW-SECRET-TOKEN');
    expect(sanitized).toContain('[REDACTED]');
  });

  it('redacts tokenized URLs entirely', () => {
    const sanitized = sanitizeMailError(
      new Error(
        '550 permanent error for https://authority.example/verify-email?token=SECRET123&email=a@example.com',
      ),
    );

    expect(sanitized).not.toContain('SECRET123');
    expect(sanitized).not.toContain('https://authority.example');
    expect(sanitized).toContain('[REDACTED_URL]');
    expect(sanitized).toContain('550 permanent error for');
  });

  it('redacts token query parameters in relative links', () => {
    const sanitized = sanitizeMailError(
      new Error('Could not open /reset-password?token=SECRET456 for delivery'),
    );

    expect(sanitized).not.toContain('SECRET456');
    expect(sanitized).toContain('token=[REDACTED]');
  });

  it('redacts bearer tokens and password-like values', () => {
    const sanitized = sanitizeMailError(
      new Error(
        'SMTP 550 Bearer abc.def.ghi password=hunter2 passwd: swordfish "password":"p4ssw0rd"',
      ),
    );

    expect(sanitized).not.toContain('abc.def.ghi');
    expect(sanitized).not.toContain('hunter2');
    expect(sanitized).not.toContain('swordfish');
    expect(sanitized).not.toContain('p4ssw0rd');
    expect(sanitized).toContain('Bearer [REDACTED]');
    expect(sanitized).toContain('password=[REDACTED]');
    expect(sanitized).toContain('passwd: [REDACTED]');
    expect(sanitized).toContain('"password":"[REDACTED]"');
  });

  it('keeps harmless errors, collapses control characters and caps length', () => {
    expect(sanitizeMailError(new Error('Connection refused'))).toBe('Connection refused');
    expect(sanitizeMailError(new Error('line one\r\n\tline two'))).toBe('line one line two');
    expect(sanitizeMailError({ unexpected: true })).toBe('Mail delivery failed');
    expect(sanitizeMailError(new Error('')).length).toBeGreaterThan(0);
    expect(sanitizeMailError(new Error('x'.repeat(2000)))).toHaveLength(1000);
  });
});
