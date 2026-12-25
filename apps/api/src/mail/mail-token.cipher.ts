import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.schema';

const CIPHER_VERSION = 'v1';
const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const HKDF_SALT = 'authority-mail-token-salt';
const HKDF_INFO = 'authority-mail-token-v1';

function invalidCiphertext(): Error {
  return new Error('Mail token ciphertext is invalid');
}

/**
 * AES-256-GCM encryption for one-time mail tokens. The raw token never leaves
 * the API process inside a BullMQ job, delivery journal or log line.
 *
 * Format: `v1.<iv base64url>.<auth tag base64url>.<ciphertext base64url>`.
 * The version is authenticated as additional data.
 */
@Injectable()
export class MailTokenCipher {
  private readonly key: Buffer;

  constructor(config: ConfigService<Env, true>) {
    const explicitKey = config.get('MAIL_TOKEN_ENCRYPTION_KEY', { infer: true });
    const secret = explicitKey ?? config.get('JWT_ACCESS_SECRET', { infer: true });

    this.key = Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(secret, 'utf8'),
        Buffer.from(HKDF_SALT, 'utf8'),
        Buffer.from(HKDF_INFO, 'utf8'),
        KEY_LENGTH,
      ),
    );
  }

  encrypt(token: string): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    cipher.setAAD(Buffer.from(CIPHER_VERSION, 'utf8'));

    const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return [
      CIPHER_VERSION,
      iv.toString('base64url'),
      authTag.toString('base64url'),
      ciphertext.toString('base64url'),
    ].join('.');
  }

  decrypt(payload: string): string {
    const parts = payload.split('.');
    const [version, ivPart, tagPart, ciphertextPart] = parts;

    if (
      parts.length !== 4 ||
      version !== CIPHER_VERSION ||
      !ivPart ||
      !tagPart ||
      !ciphertextPart
    ) {
      throw invalidCiphertext();
    }

    try {
      const iv = Buffer.from(ivPart, 'base64url');
      const authTag = Buffer.from(tagPart, 'base64url');
      const ciphertext = Buffer.from(ciphertextPart, 'base64url');

      if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
        throw invalidCiphertext();
      }

      const decipher = createDecipheriv('aes-256-gcm', this.key, iv, {
        authTagLength: AUTH_TAG_LENGTH,
      });
      decipher.setAAD(Buffer.from(CIPHER_VERSION, 'utf8'));
      decipher.setAuthTag(authTag);

      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    } catch {
      throw invalidCiphertext();
    }
  }
}
