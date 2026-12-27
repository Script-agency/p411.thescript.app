import { hkdfSync } from 'node:crypto';

export const ATTACHMENT_URL_KEY_INFO = 'authority:attachment-url:v1';

/**
 * Derive a dedicated HMAC key for attachment download URLs. A separately
 * configured secret is used as-is; otherwise the JWT access secret is passed
 * through HKDF with domain separation, so the raw JWT key is never reused.
 */
export function deriveAttachmentSigningKey(
  configuredSecret: string | undefined,
  jwtAccessSecret: string,
): Buffer {
  if (configuredSecret && configuredSecret.trim().length > 0) {
    return Buffer.from(configuredSecret, 'utf8');
  }

  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(jwtAccessSecret, 'utf8'),
      Buffer.alloc(0),
      Buffer.from(ATTACHMENT_URL_KEY_INFO, 'utf8'),
      32,
    ),
  );
}
