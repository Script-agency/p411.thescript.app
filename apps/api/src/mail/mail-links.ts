import { isSecureWebOrigin } from '../common/security/web-origin-policy';
import type { MailType } from './mail.types';

export const MAIL_LINK_PATHS: Record<MailType, string> = {
  email_verification: '/verify-email',
  password_reset: '/reset-password',
  room_invitation: '/rooms/invite',
};

export function resolveMailOrigin(webOrigin: string): string {
  const firstOrigin = webOrigin
    .split(',')
    .map((origin) => origin.trim())
    .find((origin) => origin.length > 0);

  if (!firstOrigin) {
    throw new Error('WEB_ORIGIN is empty');
  }

  if (!isSecureWebOrigin(firstOrigin)) {
    throw new Error('Mail links require HTTPS or a localhost origin');
  }

  return new URL(firstOrigin).origin;
}

export function buildMailLink(webOrigin: string, path: string, token: string): string {
  const link = new URL(path, resolveMailOrigin(webOrigin));
  link.searchParams.set('token', token);

  return link.toString();
}
