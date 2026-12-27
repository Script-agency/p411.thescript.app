import type { Redis } from 'ioredis';

/**
 * Reconnects a lazily-created ioredis client when it has not connected yet or
 * has reached the terminal `end` state. During active reconnects ioredis keeps
 * retrying in the background according to retryStrategy.
 */
export async function ensureRedisConnected(redis: Redis): Promise<void> {
  if (redis.status === 'wait' || redis.status === 'end') {
    await redis.connect();
  }
}
