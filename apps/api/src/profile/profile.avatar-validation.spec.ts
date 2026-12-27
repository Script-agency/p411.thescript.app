import { describe, expect, it } from 'vitest';

import {
  AVATAR_URL_PATTERN,
  isAvatarSignatureValid,
  isAvatarUrlForUser,
} from './profile.avatar-validation';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const WEBP = Buffer.from('RIFF0000WEBP', 'ascii');
const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('avatar validation', () => {
  it('accepts only JPEG, PNG and WebP signatures matching the declared MIME', () => {
    expect(isAvatarSignatureValid(PNG, 'image/png')).toBe(true);
    expect(isAvatarSignatureValid(JPEG, 'image/jpeg')).toBe(true);
    expect(isAvatarSignatureValid(WEBP, 'image/webp')).toBe(true);

    expect(isAvatarSignatureValid(Buffer.from('<svg></svg>'), 'image/png')).toBe(false);
    expect(isAvatarSignatureValid(PNG, 'image/jpeg')).toBe(false);
    expect(isAvatarSignatureValid(WEBP, 'image/jpeg')).toBe(false);
  });

  it('restricts avatarUrl to the current user uploaded avatar path', () => {
    expect(`/api/v1/avatars/${USER_ID}?v=1234567890`).toMatch(AVATAR_URL_PATTERN);
    expect(isAvatarUrlForUser(`/api/v1/avatars/${USER_ID}?v=123`, USER_ID)).toBe(true);
    expect(isAvatarUrlForUser(`/api/v1/avatars/${USER_ID}`, USER_ID)).toBe(true);
    expect(
      isAvatarUrlForUser('/api/v1/avatars/22222222-2222-4222-8222-222222222222?v=123', USER_ID),
    ).toBe(false);
    expect(isAvatarUrlForUser('https://tracker.example/avatar.png', USER_ID)).toBe(false);
  });
});
