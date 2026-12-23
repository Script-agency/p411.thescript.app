import type { ConfigService } from '@nestjs/config';
import type { PinoLogger } from 'nestjs-pino';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../../config/env.schema';
import { CaptchaService } from './captcha.service';

function serviceWith(values: Partial<Record<keyof Env, string>>): CaptchaService {
  const config = {
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>;
  const logger = {
    warn: vi.fn(),
  } as unknown as PinoLogger;

  return new CaptchaService(config, logger);
}

describe('CaptchaService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is disabled by default and accepts all attempts', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const service = serviceWith({ CAPTCHA_PROVIDER: 'none' });

    expect(service.isEnabled()).toBe(false);
    await expect(service.verify('token', '127.0.0.1')).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('verifies hCaptcha tokens through the configured endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const service = serviceWith({
      CAPTCHA_PROVIDER: 'hcaptcha',
      CAPTCHA_SECRET: 'secret',
      CAPTCHA_VERIFY_URL: 'https://captcha.test/verify',
    });

    expect(service.isEnabled()).toBe(true);
    await expect(service.verify('captcha-token', '127.0.0.1')).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://captcha.test/verify',
      expect.objectContaining({
        method: 'POST',
      }),
    );
  });

  it('rejects an invalid captcha response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ success: false }),
      }),
    );
    const service = serviceWith({
      CAPTCHA_PROVIDER: 'hcaptcha',
      CAPTCHA_SECRET: 'secret',
    });

    await expect(service.verify('captcha-token', '127.0.0.1')).resolves.toBe(false);
  });
});
