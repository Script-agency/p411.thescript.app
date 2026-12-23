import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import type { Env } from '../../config/env.schema';

const HCAPTCHA_VERIFY_URL = 'https://hcaptcha.com/siteverify';
const YANDEX_CAPTCHA_VERIFY_URL = 'https://smartcaptcha.yandexcloud.net/validate';
const CAPTCHA_TIMEOUT_MS = 3000;

@Injectable()
export class CaptchaService {
  constructor(
    private readonly config: ConfigService<Env, true>,
    @InjectPinoLogger(CaptchaService.name) private readonly logger: PinoLogger,
  ) {}

  isEnabled(): boolean {
    const provider = this.config.get('CAPTCHA_PROVIDER', { infer: true });
    const secret = this.config.get('CAPTCHA_SECRET', { infer: true });

    return provider !== 'none' && Boolean(secret);
  }

  async verify(token: string, ip: string): Promise<boolean> {
    const provider = this.config.get('CAPTCHA_PROVIDER', { infer: true });
    const secret = this.config.get('CAPTCHA_SECRET', { infer: true });

    if (provider === 'none' || !secret) {
      return true;
    }

    const verifyUrl =
      this.config.get('CAPTCHA_VERIFY_URL', { infer: true }) ??
      (provider === 'hcaptcha' ? HCAPTCHA_VERIFY_URL : YANDEX_CAPTCHA_VERIFY_URL);

    try {
      const response =
        provider === 'hcaptcha'
          ? await fetch(verifyUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: new URLSearchParams({
                secret,
                response: token,
                remoteip: ip,
              }),
              signal: AbortSignal.timeout(CAPTCHA_TIMEOUT_MS),
            })
          : await fetch(verifyUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                secret,
                token,
                ip,
              }),
              signal: AbortSignal.timeout(CAPTCHA_TIMEOUT_MS),
            });

      if (!response.ok) {
        this.logger.warn({ provider, status: response.status }, 'Captcha verification failed');
        return false;
      }

      const payload = (await response.json()) as Record<string, unknown>;
      const valid = provider === 'hcaptcha' ? payload.success === true : payload.status === 'ok';

      if (!valid) {
        this.logger.warn({ provider }, 'Captcha rejected a token');
      }

      return valid;
    } catch (error) {
      this.logger.warn(
        {
          provider,
          err: error instanceof Error ? error.message : String(error),
        },
        'Captcha verification error',
      );
      return false;
    }
  }
}
