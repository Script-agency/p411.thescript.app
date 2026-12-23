import type { IncomingMessage } from 'node:http';

import type { ConfigService } from '@nestjs/config';
import type { Params } from 'nestjs-pino';

import type { Env } from '../../config/env.schema';
import { resolveRequestId } from '../http/request-id';

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.currentPassword',
  'req.body.newPassword',
  'req.body.token',
  'req.body.refreshToken',
  'req.body.apiKey',
  'req.body.secret',
  'req.query.token',
  'req.query.apiKey',
  'req.query.secret',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.token',
  '*.refreshToken',
  '*.apiKey',
  '*.secret',
  '*.authorization',
];

export function createLoggerParams(config: ConfigService<Env, true>): Params {
  const nodeEnv = config.get('NODE_ENV', { infer: true });
  const level = config.get('LOG_LEVEL', { infer: true });
  const isDevelopment = nodeEnv === 'development';

  return {
    pinoHttp: {
      level,
      genReqId: (request, response) => resolveRequestId(request, response),
      customProps: (request) => ({
        requestId: (request as IncomingMessage & { id?: string }).id,
      }),
      redact: {
        paths: REDACT_PATHS,
        censor: '[REDACTED]',
      },
      autoLogging: {
        ignore: (request) => request.url?.startsWith('/api/v1/health') ?? false,
      },
      customLogLevel: (_request, response, error) => {
        if (error || response.statusCode >= 500) {
          return 'error';
        }

        if (response.statusCode >= 400) {
          return 'warn';
        }

        return 'info';
      },
      transport: isDevelopment
        ? {
            target: 'pino-pretty',
            options: {
              singleLine: true,
              translateTime: 'SYS:standard',
              ignore: 'pid,hostname',
            },
          }
        : undefined,
    },
  };
}
