import './instrument';

import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger as PinoLogger } from 'nestjs-pino';
import { API_PREFIX, APP_NAME } from '@authority/shared';

import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import type { Env } from './config/env.schema';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const logger = app.get(PinoLogger);

  app.useLogger(logger);
  configureApp(app, config);

  const port = config.get('API_PORT', { infer: true });
  await app.listen(port);
  logger.log(`${APP_NAME} API запущен: http://localhost:${port}${API_PREFIX}`);
}

bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
