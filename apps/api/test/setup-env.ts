import { config as loadEnv } from 'dotenv';

import { ENV_FILE_PATHS } from '../src/config/env-paths';

loadEnv({ path: ENV_FILE_PATHS, quiet: true });

process.env.NODE_ENV = 'test';
process.env.API_PORT = '3001';
process.env.WEB_ORIGIN = 'http://localhost:5173';
process.env.COOKIE_SECURE = 'false';
process.env.TRUST_PROXY = 'true';
process.env.RATE_LIMIT_GLOBAL_PER_MINUTE = '100000';
process.env.AUTH_RATE_LIMIT_REGISTER_PER_HOUR = '1000';
process.env.AUTH_RATE_LIMIT_LOGIN_PER_HOUR = '1000';
process.env.JWT_ACCESS_SECRET = 'test-only-jwt-secret-please-change-1234567890';
process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? 'silent';
process.env.DATABASE_URL ??=
  'postgresql://authority:authority_dev_password@localhost:5432/authority';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.ELASTICSEARCH_URL ??= 'http://localhost:9200';
process.env.SEARCH_OUTBOX_POLL_INTERVAL_MS ??= '0';
process.env.ENTRY_PURGE_POLL_INTERVAL_MS = '0';
process.env.S3_ENDPOINT ??= 'http://localhost:9000';
process.env.S3_REGION ??= 'us-east-1';
process.env.S3_BUCKET ??= 'authority';
process.env.S3_ACCESS_KEY ??= 'authority';
process.env.S3_SECRET_KEY ??= 'authority_dev_password';
process.env.S3_FORCE_PATH_STYLE ??= 'true';
process.env.SMTP_HOST ??= 'localhost';
process.env.SMTP_PORT ??= '1025';
process.env.SMTP_SECURE ??= 'false';
process.env.SMTP_FROM ??= 'Authority <noreply@authority.local>';
process.env.CLAMAV_HOST ??= 'localhost';
process.env.CLAMAV_PORT ??= '3310';

delete process.env.SENTRY_DSN;
