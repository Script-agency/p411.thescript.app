import { buildMailLink, MAIL_LINK_PATHS, resolveMailOrigin } from './mail-links';
import type { MailType } from './mail.types';

export interface MailTemplateContext {
  /** WEB_ORIGIN value (possibly a comma-separated list); the first origin is used. */
  webOrigin: string;
  token: string;
  displayName: string;
  roomName?: string;
  inviterName?: string;
}

export interface RenderedMailContent {
  type: MailType;
  subject: string;
  preheader: string;
  text: string;
  html: string;
  /** Raw action link; used by the processor for error redaction and tests. */
  link: string;
}

type LayoutInput = {
  subject: string;
  preheader: string;
  heading: string;
  greeting: string;
  paragraphs: string[];
  ctaLabel: string;
  fallbackLabel: string;
  link: string;
  origin: string;
};

function singleLine(value: string): string {
  return value
    .replace(/[\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderLayout(input: LayoutInput): string {
  const linkAttribute = escapeHtml(input.link);
  const linkText = escapeHtml(input.link);
  const paragraphs = input.paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;color:#374151;">${paragraph}</p>`,
    )
    .join('\n                  ');

  return `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>${escapeHtml(input.subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f3f4f6;color:#111827;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${escapeHtml(input.preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:#f3f4f6;">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:12px;">
            <tr>
              <td style="padding:24px 24px 8px 24px;font-size:20px;font-weight:700;letter-spacing:0.2px;color:#111827;">Authority</td>
            </tr>
            <tr>
              <td style="padding:8px 24px 0 24px;">
                <h1 style="margin:0 0 16px 0;font-size:24px;line-height:1.3;color:#111827;">${escapeHtml(input.heading)}</h1>
                <p style="margin:0 0 16px 0;font-size:16px;line-height:1.6;color:#374151;">${escapeHtml(input.greeting)}</p>
                ${paragraphs}
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">
                  <tr>
                    <td align="center" bgcolor="#2563eb" style="border-radius:8px;">
                      <a href="${linkAttribute}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(input.ctaLabel)}</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 8px 0;font-size:14px;line-height:1.5;color:#6b7280;">${escapeHtml(input.fallbackLabel)}</p>
                <p style="margin:0 0 24px 0;font-size:14px;line-height:1.5;color:#2563eb;word-break:break-all;"><a href="${linkAttribute}" style="color:#2563eb;text-decoration:underline;">${linkText}</a></p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 24px 24px 24px;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.6;color:#6b7280;">
                Это автоматическое письмо сервиса <a href="${escapeHtml(input.origin)}" style="color:#2563eb;text-decoration:none;">Authority</a>. Не отвечайте на него.<br>
                Если вы не ожидали это письмо, просто проигнорируйте его.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function greeting(displayName: string): string {
  return displayName ? `Здравствуйте, ${displayName}!` : 'Здравствуйте!';
}

export function renderMailContent(
  type: MailType,
  context: MailTemplateContext,
): RenderedMailContent {
  const origin = resolveMailOrigin(context.webOrigin);
  const link = buildMailLink(context.webOrigin, MAIL_LINK_PATHS[type], context.token);
  const displayName = singleLine(context.displayName);
  const roomName = singleLine(context.roomName ?? '');
  const inviterName = singleLine(context.inviterName ?? '');

  switch (type) {
    case 'email_verification': {
      const subject = 'Подтвердите email — Authority';
      const preheader = 'Подтвердите email в Authority — ссылка одноразовая.';
      const heading = 'Подтверждение email';
      const intro = 'Подтвердите адрес электронной почты, чтобы завершить регистрацию в Authority.';
      const note =
        'Ссылка одноразовая и ограничена по сроку действия. Если вы не регистрировались, просто проигнорируйте это письмо.';
      const ctaLabel = 'Подтвердить email';
      const fallbackLabel = 'Если кнопка не открывается, скопируйте ссылку в браузер:';

      return {
        type,
        subject,
        preheader,
        link,
        text: [greeting(displayName), '', intro, link, '', note].join('\n'),
        html: renderLayout({
          subject,
          preheader,
          heading,
          greeting: greeting(displayName),
          paragraphs: [escapeHtml(intro), escapeHtml(note)],
          ctaLabel,
          fallbackLabel,
          link,
          origin,
        }),
      };
    }
    case 'password_reset': {
      const subject = 'Сброс пароля — Authority';
      const preheader = 'Сброс пароля в Authority — ссылка одноразовая.';
      const heading = 'Сброс пароля';
      const intro =
        'Мы получили запрос на сброс пароля в Authority. Чтобы установить новый пароль, откройте ссылку:';
      const note =
        'Ссылка одноразовая и ограничена по сроку действия. Если вы не запрашивали сброс пароля, просто проигнорируйте это письмо — пароль останется прежним.';
      const ctaLabel = 'Установить новый пароль';
      const fallbackLabel = 'Если кнопка не открывается, скопируйте ссылку в браузер:';

      return {
        type,
        subject,
        preheader,
        link,
        text: [greeting(displayName), '', intro, link, '', note].join('\n'),
        html: renderLayout({
          subject,
          preheader,
          heading,
          greeting: greeting(displayName),
          paragraphs: [escapeHtml(intro), escapeHtml(note)],
          ctaLabel,
          fallbackLabel,
          link,
          origin,
        }),
      };
    }
    case 'room_invitation': {
      const effectiveRoom = roomName || 'Комната';
      const effectiveInviter = inviterName || 'Пользователь Authority';
      const subject = `Приглашение в комнату «${effectiveRoom}» — Authority`;
      const preheader = `Приглашение в комнату «${effectiveRoom}» в Authority.`;
      const heading = 'Приглашение в комнату';
      const intro = `${effectiveInviter} приглашает вас в комнату «${effectiveRoom}» в Authority.`;
      const note =
        'Ссылка одноразовая и ограничена по сроку действия. Если вы не ожидали приглашение, просто проигнорируйте это письмо.';
      const ctaLabel = 'Принять приглашение';
      const fallbackLabel = 'Если кнопка не открывается, скопируйте ссылку в браузер:';

      return {
        type,
        subject,
        preheader,
        link,
        text: [
          greeting(displayName),
          '',
          intro,
          '',
          'Чтобы принять приглашение, откройте ссылку:',
          link,
          '',
          note,
        ].join('\n'),
        html: renderLayout({
          subject,
          preheader,
          heading,
          greeting: greeting(displayName),
          paragraphs: [escapeHtml(intro), escapeHtml(note)],
          ctaLabel,
          fallbackLabel,
          link,
          origin,
        }),
      };
    }
  }
}
