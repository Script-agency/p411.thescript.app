import { createHash } from 'node:crypto';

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

type MemoryCounter = {
  count: number;
  expiresAt: number;
};

function hashIp(ip: string): string {
  return createHash('sha256').update(ip).digest('hex').slice(0, 32);
}

@Injectable()
export class LoginAttemptService {
  private readonly memoryFailures = new Map<string, MemoryCounter>();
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
    const blockKey = this.pairBlockKey(emailHash, ip);
    const emailFailureKey = this.emailFailureKey(emailHash);
    const [blockTtl, emailFailures] = await Promise.all([
      this.getBlockTtl(blockKey),
      this.getFailureCount(emailFailureKey),
    ]);
    const maxFailures = this.config.get('AUTH_LOGIN_MAX_FAILURES', { infer: true });
    const captchaRequiredByEmail = emailFailures >= maxFailures;

    if (blockTtl <= 0 && !captchaRequiredByEmail) {
      return;
    }

    if (!this.captcha.isEnabled()) {
      if (blockTtl > 0) {
        throw new RateLimitExceededException(
          blockTtl,
          'LOGIN_BLOCKED',
          'Too many failed login attempts',
        );
      }

      return;
    }

    const retryAfterSeconds =
      blockTtl > 0 ? blockTtl : Math.max(1, await this.getFailureTtl(emailFailureKey));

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

  async recordFailure(emailHash: string, ip: string): Promise<void> {
    const maxFailures = this.config.get('AUTH_LOGIN_MAX_FAILURES', { infer: true });
    const pairFailureKey = this.pairFailureKey(emailHash, ip);
    const pairCount = await this.incrementFailure(pairFailureKey);

    // Global per-email failures only raise the captcha requirement; they never
    // lock the account globally and therefore do not enable lockout DoS.
    await this.incrementFailure(this.emailFailureKey(emailHash));

    if (pairCount < maxFailures) {
      return;
    }

    const exponent = Math.min(pairCount - maxFailures, 20);
    const baseSeconds = this.config.get('AUTH_LOGIN_BASE_BLOCK_SECONDS', { infer: true });
    const maxSeconds = this.config.get('AUTH_LOGIN_MAX_BLOCK_SECONDS', { infer: true });
    const blockSeconds = Math.min(baseSeconds * 2 ** exponent, maxSeconds);
    const created = await this.setBlockIfAbsent(this.pairBlockKey(emailHash, ip), blockSeconds);

    if (created) {
      this.logger.warn(
        {
          attempts: pairCount,
          retryAfterSeconds: blockSeconds,
        },
        'Login temporarily blocked',
      );
    }
  }

  async reset(emailHash: string, ip: string): Promise<void> {
    const keys = [
      this.pairFailureKey(emailHash, ip),
      this.pairBlockKey(emailHash, ip),
      this.emailFailureKey(emailHash),
    ];

    for (const key of keys) {
      this.memoryFailures.delete(key);
      this.memoryBlocks.delete(key);
    }

    try {
      await ensureRedisConnected(this.redis);
      await this.redis.del(...keys);
      this.fallbackWarned = false;
    } catch (error) {
      this.warnFallback('reset', error);
    }
  }

  private async incrementFailure(key: string): Promise<number> {
    const windowSeconds = this.config.get('AUTH_LOGIN_FAILURE_WINDOW_SECONDS', { infer: true });

    try {
      await ensureRedisConnected(this.redis);
      const count = await this.redis.incr(key);

      if (count === 1) {
        await this.redis.expire(key, windowSeconds);
      }

      this.fallbackWarned = false;
      return count;
    } catch (error) {
      this.warnFallback('recordFailure', error);
      return this.incrementFailureInMemory(key, windowSeconds);
    }
  }

  private async getFailureCount(key: string): Promise<number> {
    try {
      await ensureRedisConnected(this.redis);
      const raw = await this.redis.get(key);
      return raw ? Number(raw) : 0;
    } catch (error) {
      this.warnFallback('assertNotBlocked', error);
      const entry = this.memoryFailures.get(key);

      if (!entry || entry.expiresAt <= Date.now()) {
        this.memoryFailures.delete(key);
        return 0;
      }

      return entry.count;
    }
  }

  private async getFailureTtl(key: string): Promise<number> {
    try {
      await ensureRedisConnected(this.redis);
      return await this.redis.ttl(key);
    } catch (error) {
      this.warnFallback('assertNotBlocked', error);
      const entry = this.memoryFailures.get(key);

      if (!entry || entry.expiresAt <= Date.now()) {
        this.memoryFailures.delete(key);
        return -2;
      }

      return Math.max(1, Math.ceil((entry.expiresAt - Date.now()) / 1000));
    }
  }

  private async getBlockTtl(key: string): Promise<number> {
    try {
      await ensureRedisConnected(this.redis);
      return await this.redis.ttl(key);
    } catch (error) {
      this.warnFallback('assertNotBlocked', error);
      const expiresAt = this.memoryBlocks.get(key);

      if (!expiresAt || expiresAt <= Date.now()) {
        this.memoryBlocks.delete(key);
        return -2;
      }

      return Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
    }
  }

  private async setBlockIfAbsent(key: string, seconds: number): Promise<boolean> {
    try {
      await ensureRedisConnected(this.redis);
      const result = await this.redis.set(key, '1', 'EX', seconds, 'NX');
      this.fallbackWarned = false;
      return result !== null;
    } catch (error) {
      this.warnFallback('recordFailure', error);
      const now = Date.now();
      const existing = this.memoryBlocks.get(key);

      if (existing && existing > now) {
        return false;
      }

      this.memoryBlocks.set(key, now + seconds * 1000);
      return true;
    }
  }

  private incrementFailureInMemory(key: string, windowSeconds: number): number {
    const now = Date.now();
    const existing = this.memoryFailures.get(key);
    const entry =
      existing && existing.expiresAt > now
        ? { count: existing.count + 1, expiresAt: existing.expiresAt }
        : { count: 1, expiresAt: now + windowSeconds * 1000 };

    this.memoryFailures.set(key, entry);
    return entry.count;
  }

  private pairFailureKey(emailHash: string, ip: string): string {
    return `${LOGIN_FAILURE_PREFIX}pair:${emailHash}:${hashIp(ip)}`;
  }

  private pairBlockKey(emailHash: string, ip: string): string {
    return `${LOGIN_BLOCK_PREFIX}pair:${emailHash}:${hashIp(ip)}`;
  }

  private emailFailureKey(emailHash: string): string {
    return `${LOGIN_FAILURE_PREFIX}email:${emailHash}`;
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
