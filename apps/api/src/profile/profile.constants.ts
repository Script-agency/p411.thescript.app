export const MAX_AVATAR_SIZE_BYTES = 2 * 1024 * 1024;

export const AVATAR_MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function getAvatarKey(userId: string): string {
  return `avatars/${userId}/avatar`;
}
