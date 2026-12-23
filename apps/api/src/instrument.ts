import { config as loadEnv } from 'dotenv';
import * as Sentry from '@sentry/nestjs';

import { ENV_FILE_PATHS } from './config/env-paths';
import { sanitizeSentryBreadcrumb, sanitizeSentryEvent } from './sentry/sentry-sanitizer';

loadEnv({ path: ENV_FILE_PATHS, quiet: true });

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function parseSampleRate(value: string | undefined): number {
  const parsed = Number(value ?? '0.1');

  if (!Number.isFinite(parsed)) {
    return 0.1;
  }

  return Math.min(Math.max(parsed, 0), 1);
}

const dsn = process.env.SENTRY_DSN?.trim();

if (dsn && isValidUrl(dsn)) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
    tracesSampleRate: parseSampleRate(process.env.SENTRY_TRACES_SAMPLE_RATE),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: false,
        response: false,
      },
      httpBodies: [],
      urlQueryParams: false,
    },
    beforeSend: sanitizeSentryEvent,
    beforeBreadcrumb: sanitizeSentryBreadcrumb,
  });
}
