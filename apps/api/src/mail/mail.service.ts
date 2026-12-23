import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { Env } from '../config/env.schema';

export interface VerificationEmailPayload {
  to: string;
  displayName: string;
  token: string;
}

export interface PasswordResetEmailPayload {
  to: string;
  displayName: string;
  token: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly transporter: Transporter;
  private readonly from: string;
  private readonly webOrigin: string;

  constructor(
    config: ConfigService<Env, true>,
    @InjectPinoLogger(MailService.name) private readonly logger: PinoLogger,
  ) {
    this.transporter = nodemailer.createTransport({
      host: config.get('SMTP_HOST', { infer: true }),
      port: config.get('SMTP_PORT', { infer: true }),
      secure: config.get('SMTP_SECURE', { infer: true }),
    });
    this.from = config.get('SMTP_FROM', { infer: true });
    this.webOrigin =
      config.get('WEB_ORIGIN', { infer: true }).split(',')[0]?.trim() ?? 'http://localhost:5173';
  }

  onModuleDestroy(): void {
    this.transporter.close();
  }

  async sendVerificationEmail(payload: VerificationEmailPayload): Promise<void> {
    const link = new URL('/verify-email', this.webOrigin);
    link.searchParams.set('token', payload.token);

    const result = await this.transporter.sendMail({
      from: this.from,
      to: payload.to,
      subject: 'Подтвердите email — Authority',
      text: [
        `Здравствуйте, ${payload.displayName}!`,
        '',
        'Подтвердите адрес электронной почты:',
        link.toString(),
        '',
        'Ссылка одноразовая и ограничена по сроку действия.',
      ].join('\n'),
      html: [
        `<p>Здравствуйте, ${escapeHtml(payload.displayName)}!</p>`,
        '<p>Подтвердите адрес электронной почты:</p>',
        `<p><a href="${link.toString()}">Подтвердить email</a></p>`,
        '<p>Ссылка одноразовая и ограничена по сроку действия.</p>',
      ].join(''),
    });

    this.logger.info({ messageId: result.messageId }, 'Verification email sent');
  }

  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<void> {
    const link = new URL('/reset-password', this.webOrigin);
    link.searchParams.set('token', payload.token);

    const result = await this.transporter.sendMail({
      from: this.from,
      to: payload.to,
      subject: 'Сброс пароля — Authority',
      text: [
        `Здравствуйте, ${payload.displayName}!`,
        '',
        'Чтобы установить новый пароль, перейдите по ссылке:',
        link.toString(),
        '',
        'Ссылка одноразовая и ограничена по сроку действия. Если вы не запрашивали сброс, проигнорируйте письмо.',
      ].join('\n'),
      html: [
        `<p>Здравствуйте, ${escapeHtml(payload.displayName)}!</p>`,
        '<p>Чтобы установить новый пароль, перейдите по ссылке:</p>',
        `<p><a href="${link.toString()}">Установить новый пароль</a></p>`,
        '<p>Ссылка одноразовая и ограничена по сроку действия. Если вы не запрашивали сброс, проигнорируйте письмо.</p>',
      ].join(''),
    });

    this.logger.info({ messageId: result.messageId }, 'Password reset email sent');
  }
}
