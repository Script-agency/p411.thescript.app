import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

import { CaptchaService } from '../common/captcha/captcha.service';
import { RateLimitExceededException } from '../common/rate-limit/rate-limit.exception';
import { ensureRedisConnected } from '../common/redis/redis-connection';
import type { Env } from '../config/env.schema';
import { REDIS_CLIENT } from '../infrastructure/infrastructure.tokens';

const LOGIN_FAILURE_PREFIX = 'login:fail:';
const LOGIN_BLOCK_PREFIX = 'login:block:';

type MemoryFailure = {
  count: number;
  expiresAt: number;
};

@Injectable()
export class LoginAttemptService {
  private readonly memoryFailures = new Map<string, MemoryFailure>();
  private readonly memoryBlocks = new Map<string, number>();
  private fallbackWarned = false;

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
    const retryAfterSeconds = await this.getBlockTtl(emailHash);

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
    let count: number;

    try {
      await ensureRedisConnected(this.redis);
      count = await this.redis.incr(failureKey);

      if (count === 1) {
        await this.redis.expire(
          failureKey,
          this.config.get('AUTH_LOGIN_FAILURE_WINDOW_SECONDS', { infer: true }),
        );
      }

      this.fallbackWarned = false;
    } catch (error) {
      this.warnFallback('recordFailure', error);
      count = this.recordFailureInMemory(emailHash);
    }

    if (count >= maxFailures) {
      const exponent = count - maxFailures;
      const baseSeconds = this.config.get('AUTH_LOGIN_BASE_BLOCK_SECONDS', { infer: true });
      const maxSeconds = this.config.get('AUTH_LOGIN_MAX_BLOCK_SECONDS', { infer: true });
      const blockSeconds = Math.min(baseSeconds * 2 ** exponent, maxSeconds);

      try {
        await ensureRedisConnected(this.redis);
        await this.redis.set(this.blockKey(emailHash), '1', 'EX', blockSeconds);
      } catch (error) {
        this.warnFallback('recordFailure', error);
        this.memoryBlocks.set(emailHash, Date.now() + blockSeconds * 1000);
      }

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
    this.memoryFailures.delete(emailHash);
    this.memoryBlocks.delete(emailHash);

    try {
      await ensureRedisConnected(this.redis);
      await this.redis.del(this.failureKey(emailHash), this.blockKey(emailHash));
    } catch (error) {
      this.warnFallback('reset', error);
    }
  }

  private async getBlockTtl(emailHash: string): Promise<number> {
    try {
      await ensureRedisConnected(this.redis);
      return await this.redis.ttl(this.blockKey(emailHash));
    } catch (error) {
      this.warnFallback('assertNotBlocked', error);
      const expiresAt = this.memoryBlocks.get(emailHash);

      if (!expiresAt || expiresAt <= Date.now()) {
        this.memoryBlocks.delete(emailHash);
        return -2;
      }

      return Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
    }
  }

  private recordFailureInMemory(emailHash: string): number {
    const now = Date.now();
    const existing = this.memoryFailures.get(emailHash);
    const windowMs = this.config.get('AUTH_LOGIN_FAILURE_WINDOW_SECONDS', { infer: true }) * 1000;
    const entry =
      existing && existing.expiresAt > now
        ? { count: existing.count + 1, expiresAt: existing.expiresAt }
        : { count: 1, expiresAt: now + windowMs };

    this.memoryFailures.set(emailHash, entry);
    return entry.count;
  }

  private failureKey(emailHash: string): string {
    return `${LOGIN_FAILURE_PREFIX}${emailHash}`;
  }

  private blockKey(emailHash: string): string {
    return `${LOGIN_BLOCK_PREFIX}${emailHash}`;
  }

  private warnFallback(operation: string, error: unknown): void {
    if (this.fallbackWarned) {
      return;
    }

    this.fallbackWarned = true;
    this.logger.warn(
      {
        operation,
        err: error instanceof Error ? error.message : String(error),
      },
      'Redis is unavailable; using the in-memory login-attempt fallback',
    );
  }
}
