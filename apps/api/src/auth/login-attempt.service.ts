import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { CaptchaService } from '../common/captcha/captcha.service';
import { RateLimitExceededException } from '../common/rate-limit/rate-limit.exception';
import type { Env } from '../config/env.schema';
import { REDIS_CLIENT } from '../infrastructure/infrastructure.tokens';

const LOGIN_FAILURE_PREFIX = 'login:fail:';
const LOGIN_BLOCK_PREFIX = 'login:block:';

@Injectable()
export class LoginAttemptService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly config: ConfigService<Env, true>,
    private readonly captcha: CaptchaService,
    @InjectPinoLogger(LoginAttemptService.name) private readonly logger: PinoLogger,
  ) {}

  async assertNotBlocked(
    emailHash: string,
    ip: string,
    captchaToken: string | null,
  ): Promise<void> {
    const retryAfterSeconds = await this.redis.ttl(this.blockKey(emailHash));

    if (retryAfterSeconds <= 0) {
      return;
    }

    if (!this.captcha.isEnabled()) {
      throw new RateLimitExceededException(
        retryAfterSeconds,
        'LOGIN_BLOCKED',
        'Too many failed login attempts',
      );
    }

    if (!captchaToken) {
      throw new RateLimitExceededException(
        retryAfterSeconds,
        'CAPTCHA_REQUIRED',
        'Captcha is required after failed login attempts',
      );
    }

    if (!(await this.captcha.verify(captchaToken, ip))) {
      throw new RateLimitExceededException(
        retryAfterSeconds,
        'CAPTCHA_INVALID',
        'Captcha verification failed',
      );
    }
  }

  async recordFailure(emailHash: string): Promise<void> {
    const maxFailures = this.config.get('AUTH_LOGIN_MAX_FAILURES', { infer: true });
    const failureKey = this.failureKey(emailHash);
    const count = await this.redis.incr(failureKey);

    if (count === 1) {
      await this.redis.expire(
        failureKey,
        this.config.get('AUTH_LOGIN_FAILURE_WINDOW_SECONDS', { infer: true }),
      );
    }

    if (count >= maxFailures) {
      const exponent = count - maxFailures;
      const baseSeconds = this.config.get('AUTH_LOGIN_BASE_BLOCK_SECONDS', { infer: true });
      const maxSeconds = this.config.get('AUTH_LOGIN_MAX_BLOCK_SECONDS', { infer: true });
      const blockSeconds = Math.min(baseSeconds * 2 ** exponent, maxSeconds);

      await this.redis.set(this.blockKey(emailHash), '1', 'EX', blockSeconds);
      this.logger.warn(
        {
          attempts: count,
          retryAfterSeconds: blockSeconds,
        },
        'Login temporarily blocked',
      );
    }
  }

  async reset(emailHash: string): Promise<void> {
    await this.redis.del(this.failureKey(emailHash), this.blockKey(emailHash));
  }

  private failureKey(emailHash: string): string {
    return `${LOGIN_FAILURE_PREFIX}${emailHash}`;
  }

  private blockKey(emailHash: string): string {
    return `${LOGIN_BLOCK_PREFIX}${emailHash}`;
  }
}
