import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { ATTACHMENT_URL_KEY_INFO, deriveAttachmentSigningKey } from './attachment-url-signing';

describe('attachment URL signing key', () => {
  it('uses an explicitly configured secret as-is', () => {
    const secret = 'attachment-secret-that-is-at-least-32-chars';
    expect(deriveAttachmentSigningKey(secret, 'jwt-secret').toString('utf8')).toBe(secret);
  });

  it('derives a domain-separated 32-byte key instead of using raw JWT secret', () => {
    const jwtSecret = 'jwt-access-secret-that-is-at-least-32-chars';
    const derived = deriveAttachmentSigningKey(undefined, jwtSecret);

    expect(derived).toHaveLength(32);
    expect(derived.toString('utf8')).not.toBe(jwtSecret);
    expect(derived).toEqual(deriveAttachmentSigningKey(undefined, jwtSecret));

    const message = 'attachment-id:123:viewer';
    const derivedSignature = createHmac('sha256', derived).update(message).digest('base64url');
    const rawJwtSignature = createHmac('sha256', jwtSecret).update(message).digest('base64url');

    expect(derivedSignature).not.toBe(rawJwtSignature);
    expect(ATTACHMENT_URL_KEY_INFO).toContain('attachment-url');
  });
});
