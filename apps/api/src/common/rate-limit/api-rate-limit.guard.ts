import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import type { Env } from '../../config/env.schema';
import { RateLimitExceededException } from './rate-limit.exception';
import { RateLimitService } from './rate-limit.service';

@Injectable()
export class ApiRateLimitGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly rateLimit: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    if (
      request.method === 'OPTIONS' ||
      request.path.startsWith('/api/v1/health') ||
      request.path.startsWith('/api/docs')
    ) {
      return true;
    }

    const limit = this.config.get('RATE_LIMIT_GLOBAL_PER_MINUTE', { infer: true });
    const result = await this.rateLimit.consume(`global:${request.ip ?? 'unknown'}`, limit, 60);

    if (!result.allowed) {
      throw new RateLimitExceededException(result.retryAfterSeconds);
    }

    return true;
  }
}
