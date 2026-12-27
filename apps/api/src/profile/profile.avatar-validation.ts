export const AVATAR_URL_MAX_LENGTH = 120;
export const AVATAR_URL_PATTERN =
  /^\/api\/v1\/avatars\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\?v=\d{1,20})?$/i;

export function isAvatarSignatureValid(buffer: Buffer, mimeType: string): boolean {
  switch (mimeType.toLowerCase()) {
    case 'image/png':
      return buffer
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/jpeg':
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    default:
      return false;
  }
}

export function isAvatarUrlForUser(value: string, userId: string): boolean {
  const escapedUserId = userId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^/api/v1/avatars/${escapedUserId}(?:\\?v=\\d{1,20})?$`, 'i').test(value);
}
