import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';

import type { Env } from '../config/env.schema';
import { MailTokenCipher } from './mail-token.cipher';

const JWT_SECRET = 'test-only-jwt-secret-please-change-1234567890';
const EXPLICIT_KEY = 'x'.repeat(32);

function createCipher(values: { explicitKey?: string; jwtSecret?: string } = {}): MailTokenCipher {
  const configValues: Record<string, string | undefined> = {
    MAIL_TOKEN_ENCRYPTION_KEY: values.explicitKey,
    JWT_ACCESS_SECRET: values.jwtSecret ?? JWT_SECRET,
  };
  const config = {
    get: (key: string) => configValues[key],
  } as unknown as ConfigService<Env, true>;

  return new MailTokenCipher(config);
}

function flipBase64UrlCharacter(part: string): string {
  const first = part[0] ?? 'A';
  const replacement = first === 'A' ? 'B' : 'A';

  return `${replacement}${part.slice(1)}`;
}

describe('MailTokenCipher', () => {
  it('round-trips UTF-8 tokens and uses the versioned format', () => {
    const cipher = createCipher();
    const token = 'токен-ABC_123+/=';
    const encrypted = cipher.encrypt(token);

    expect(encrypted).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(encrypted).not.toContain(token);
    expect(cipher.decrypt(encrypted)).toBe(token);
  });

  it('uses a unique random IV for every encryption', () => {
    const cipher = createCipher();
    const first = cipher.encrypt('same-token');
    const second = cipher.encrypt('same-token');

    expect(first).not.toBe(second);
    expect(cipher.decrypt(first)).toBe('same-token');
    expect(cipher.decrypt(second)).toBe('same-token');
    expect(first.split('.')[1]).not.toBe(second.split('.')[1]);
  });

  it('rejects tampered ciphertext, IV, auth tag and version', () => {
    const cipher = createCipher();
    const encrypted = cipher.encrypt('secret-token');
    const [version, iv, tag, ciphertext] = encrypted.split('.') as [string, string, string, string];

    expect(() =>
      cipher.decrypt(`${version}.${iv}.${tag}.${flipBase64UrlCharacter(ciphertext)}`),
    ).toThrow(/invalid/);
    expect(() =>
      cipher.decrypt(`${version}.${flipBase64UrlCharacter(iv)}.${tag}.${ciphertext}`),
    ).toThrow(/invalid/);
    expect(() =>
      cipher.decrypt(`${version}.${iv}.${flipBase64UrlCharacter(tag)}.${ciphertext}`),
    ).toThrow(/invalid/);
    expect(() => cipher.decrypt(`v2.${iv}.${tag}.${ciphertext}`)).toThrow(/invalid/);
    expect(() => cipher.decrypt('not-a-ciphertext')).toThrow(/invalid/);
    expect(() => cipher.decrypt(`${version}.${iv}.${tag}`)).toThrow(/invalid/);
  });

  it('derives a different key from JWT_ACCESS_SECRET than from an explicit key', () => {
    const fallbackCipher = createCipher();
    const explicitCipher = createCipher({ explicitKey: EXPLICIT_KEY });
    const encrypted = fallbackCipher.encrypt('token');

    expect(() => explicitCipher.decrypt(encrypted)).toThrow(/invalid/);
    expect(explicitCipher.decrypt(explicitCipher.encrypt('token'))).toBe('token');
  });
});
