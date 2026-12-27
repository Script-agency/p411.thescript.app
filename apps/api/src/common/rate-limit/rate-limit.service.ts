import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Redis } from 'ioredis';

import { REDIS_CLIENT } from '../../infrastructure/infrastructure.tokens';
import { ensureRedisConnected } from '../redis/redis-connection';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const FIXED_WINDOW_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
return {current, ttl}
`;

type MemoryCounter = {
  count: number;
  expiresAt: number;
};

@Injectable()
export class RateLimitService implements OnModuleInit {
  private readonly logger = new Logger(RateLimitService.name);
  private readonly memoryCounters = new Map<string, MemoryCounter>();
  private fallbackWarned = false;

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async onModuleInit(): Promise<void> {
    try {
      await ensureRedisConnected(this.redis);
    } catch (error) {
      this.warnFallback('connect', error);
    }
  }

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    try {
      await ensureRedisConnected(this.redis);
      const result = (await this.redis.eval(
        FIXED_WINDOW_SCRIPT,
        1,
        `rate-limit:${key}`,
        String(windowSeconds),
      )) as [number, number];

      this.fallbackWarned = false;

      return this.toResult(Number(result[0]), Number(result[1]), limit);
    } catch (error) {
      this.warnFallback('consume', error);
      return this.consumeInMemory(key, limit, windowSeconds);
    }
  }

  private consumeInMemory(key: string, limit: number, windowSeconds: number): RateLimitResult {
    const now = Date.now();
    const existing = this.memoryCounters.get(key);
    const counter =
      existing && existing.expiresAt > now
        ? { count: existing.count + 1, expiresAt: existing.expiresAt }
        : { count: 1, expiresAt: now + windowSeconds * 1000 };

    this.memoryCounters.set(key, counter);

    if (this.memoryCounters.size > 5000) {
      for (const [entryKey, entry] of this.memoryCounters) {
        if (entry.expiresAt <= now) {
          this.memoryCounters.delete(entryKey);
        }
      }
    }

    const retryAfterSeconds = Math.max(1, Math.ceil((counter.expiresAt - now) / 1000));
    return this.toResult(counter.count, retryAfterSeconds, limit);
  }

  private toResult(count: number, retryAfterSeconds: number, limit: number): RateLimitResult {
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds,
    };
  }

  private warnFallback(operation: string, error: unknown): void {
    if (this.fallbackWarned) {
      return;
    }

    this.fallbackWarned = true;
    this.logger.warn(
      `Redis is unavailable during ${operation}; using the in-memory rate-limit fallback: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}
