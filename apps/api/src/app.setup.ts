import type { INestApplication } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { API_PREFIX } from '@authority/shared';
import cookieParser from 'cookie-parser';
import {
  json,
  urlencoded,
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import helmet from 'helmet';

import { createCsrfMiddleware } from './common/security/csrf';
import type { Env } from './config/env.schema';
import { parseCorsOrigins } from './config/cors';
import { setupOpenApi } from './openapi/setup-openapi';

const JSON_BODY_LIMIT = '1mb';

export function configureApp(app: INestApplication, config: ConfigService<Env, true>): void {
  const expressInstance = app.getHttpAdapter().getInstance() as Express;

  expressInstance.disable('x-powered-by');

  if (config.get('TRUST_PROXY', { infer: true })) {
    expressInstance.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          baseUri: ["'self'"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          objectSrc: ["'none'"],
          scriptSrc: ["'self'"],
          scriptSrcAttr: ["'none'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
        },
      },
      crossOriginResourcePolicy: {
        policy: 'same-site',
      },
      frameguard: {
        action: 'deny',
      },
      hsts: {
        maxAge: 31_536_000,
        includeSubDomains: true,
      },
      referrerPolicy: {
        policy: 'strict-origin-when-cross-origin',
      },
    }),
  );

  app.use((request: Request, response: Response, next: NextFunction) => {
    void request;
    response.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=()',
    );
    next();
  });

  app.enableCors({
    origin: parseCorsOrigins(config.get('WEB_ORIGIN', { infer: true })),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'Idempotency-Key',
      'X-Captcha-Token',
      'X-CSRF-Token',
      'X-Request-Id',
    ],
    exposedHeaders: ['Content-Disposition', 'Retry-After', 'X-Request-Id'],
  });

  app.use(json({ limit: JSON_BODY_LIMIT }));
  app.use(urlencoded({ extended: true, limit: JSON_BODY_LIMIT }));
  app.use(cookieParser());
  app.use(createCsrfMiddleware(config.get('COOKIE_SECURE', { infer: true })));

  app.setGlobalPrefix(API_PREFIX.replace(/^\//, ''));
  app.enableShutdownHooks();
  setupOpenApi(app);
}
