import type { INestApplication } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { API_PREFIX } from '@authority/shared';

import type { Env } from './config/env.schema';
import { parseCorsOrigins } from './config/cors';
import { setupOpenApi } from './openapi/setup-openapi';

export function configureApp(app: INestApplication, config: ConfigService<Env, true>): void {
  app.setGlobalPrefix(API_PREFIX.replace(/^\//, ''));
  app.enableCors({
    origin: parseCorsOrigins(config.get('WEB_ORIGIN', { infer: true })),
    credentials: true,
  });
  app.enableShutdownHooks();
  setupOpenApi(app);
}
