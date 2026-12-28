import {
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { S3Client } from '@aws-sdk/client-s3';
import { Client as ElasticsearchClient } from '@elastic/elasticsearch';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Redis } from 'ioredis';
import { Pool } from 'pg';

import type { Env } from '../config/env.schema';
import { databaseSchema, type DatabaseSchema } from '../database/schema';
import {
  DATABASE_POOL,
  DRIZZLE,
  ELASTICSEARCH_CLIENT,
  REDIS_CLIENT,
  S3_CLIENT,
} from './infrastructure.tokens';

@Injectable()
class ClientsLifecycleService implements OnApplicationShutdown {
  private readonly logger = new Logger(ClientsLifecycleService.name);

  constructor(
    @Inject(DATABASE_POOL) private readonly databasePool: Pool,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(ELASTICSEARCH_CLIENT) private readonly elasticsearch: ElasticsearchClient,
    @Inject(S3_CLIENT) private readonly s3: S3Client,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    const redisClose = async (): Promise<void> => {
      if (this.redis.status === 'end') {
        return;
      }

      try {
        await this.redis.quit();
      } catch {
        this.redis.disconnect();
      }
    };

    const results = await Promise.allSettled([
      this.databasePool.end(),
      redisClose(),
      this.elasticsearch.close(),
      Promise.resolve(this.s3.destroy()),
    ]);

    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.warn(`Failed to close an infrastructure client: ${String(result.reason)}`);
      }
    }
  }
}

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): Pool => {
        const pool = new Pool({
          connectionString: config.get('DATABASE_URL', { infer: true }),
          max: config.get('DATABASE_POOL_MAX', { infer: true }),
          connectionTimeoutMillis: config.get('DATABASE_CONNECTION_TIMEOUT_MS', { infer: true }),
          idleTimeoutMillis: config.get('DATABASE_IDLE_TIMEOUT_MS', { infer: true }),
          query_timeout: config.get('DATABASE_QUERY_TIMEOUT_MS', { infer: true }),
          application_name: 'authority-api',
        });

        const logger = new Logger('PostgresPool');
        pool.on('error', (error) => {
          logger.warn(`Idle PostgreSQL client error: ${error.message}`);
        });

        return pool;
      },
    },
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): Redis => {
        const redis = new Redis(config.get('REDIS_URL', { infer: true }), {
          lazyConnect: true,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
          connectTimeout: 2000,
          retryStrategy: (attempt) => Math.min(attempt * 200, 5000),
        });

        const logger = new Logger('RedisClient');
        redis.on('error', (error) => {
          logger.warn(`Redis connection error: ${error.message}`);
        });

        return redis;
      },
    },
    {
      provide: DRIZZLE,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool): NodePgDatabase<DatabaseSchema> =>
        drizzle(pool, { schema: databaseSchema }),
    },
    {
      provide: ELASTICSEARCH_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): ElasticsearchClient =>
        new ElasticsearchClient({
          node: config.get('ELASTICSEARCH_URL', { infer: true }),
          maxRetries: 0,
          requestTimeout: 3000,
          sniffOnStart: false,
        }),
    },
    {
      provide: S3_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): S3Client =>
        new S3Client({
          endpoint: config.get('S3_ENDPOINT', { infer: true }),
          region: config.get('S3_REGION', { infer: true }),
          credentials: {
            accessKeyId: config.get('S3_ACCESS_KEY', { infer: true }),
            secretAccessKey: config.get('S3_SECRET_KEY', { infer: true }),
          },
          forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
          maxAttempts: 1,
        }),
    },
    ClientsLifecycleService,
  ],
  exports: [DATABASE_POOL, DRIZZLE, REDIS_CLIENT, ELASTICSEARCH_CLIENT, S3_CLIENT],
})
export class InfrastructureModule {}
