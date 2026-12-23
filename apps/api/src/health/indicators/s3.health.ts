import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HealthIndicatorService, type HealthIndicatorResult } from '@nestjs/terminus';
import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';

import type { Env } from '../../config/env.schema';
import { S3_CLIENT } from '../../infrastructure/infrastructure.tokens';

@Injectable()
export class S3HealthIndicator {
  constructor(
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    private readonly config: ConfigService<Env, true>,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);

    try {
      await this.s3.send(
        new HeadBucketCommand({
          Bucket: this.config.get('S3_BUCKET', { infer: true }),
        }),
        { abortSignal: AbortSignal.timeout(3000) },
      );

      return indicator.up();
    } catch {
      return indicator.down({ message: 'S3 bucket is unavailable' });
    }
  }
}
