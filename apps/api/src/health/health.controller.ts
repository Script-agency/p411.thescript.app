import { Controller, Get, Header, Res, ServiceUnavailableException } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import type { Response } from 'express';
import { getApiHealth, type ApiHealthResponse } from '@authority/shared';

import { Public } from '../auth/access.decorators';
import { ElasticsearchHealthIndicator } from './indicators/elasticsearch.health';
import { PostgresHealthIndicator } from './indicators/postgres.health';
import { RedisHealthIndicator } from './indicators/redis.health';
import { S3HealthIndicator } from './indicators/s3.health';

@Controller('health')
@Public()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly postgres: PostgresHealthIndicator,
    private readonly redis: RedisHealthIndicator,
    private readonly elasticsearch: ElasticsearchHealthIndicator,
    private readonly s3: S3HealthIndicator,
  ) {}

  @Get('live')
  @Header('Cache-Control', 'no-store')
  live(): ApiHealthResponse {
    return getApiHealth();
  }

  @Get('ready')
  @HealthCheck()
  async ready(@Res({ passthrough: true }) response: Response): Promise<unknown> {
    try {
      return await this.health.check([
        () => this.postgres.isHealthy('postgres'),
        () => this.redis.isHealthy('redis'),
        () => this.elasticsearch.isHealthy('elasticsearch'),
        () => this.s3.isHealthy('s3'),
      ]);
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        response.status(503);
        return error.getResponse();
      }

      throw error;
    }
  }
}
