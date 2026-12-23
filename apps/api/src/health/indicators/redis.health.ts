import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService, type HealthIndicatorResult } from '@nestjs/terminus';
import { Redis } from 'ioredis';

import { REDIS_CLIENT } from '../../infrastructure/infrastructure.tokens';

@Injectable()
export class RedisHealthIndicator {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);

    try {
      if (this.redis.status === 'wait' || this.redis.status === 'end') {
        await this.redis.connect();
      }

      const response = await this.redis.ping();

      if (response !== 'PONG') {
        return indicator.down({ message: 'Redis returned an unexpected response' });
      }

      return indicator.up();
    } catch {
      return indicator.down({ message: 'Redis is unavailable' });
    }
  }
}
