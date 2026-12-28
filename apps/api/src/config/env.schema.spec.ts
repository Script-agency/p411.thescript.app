import { describe, expect, it } from 'vitest';

import { validateEnv } from './env.schema';

const PRODUCTION_JWT_ACCESS_SECRET = 'prod-7f0c2f7a4a5d4a6d90f2c9f7c3e1b5a2';

function validEnv(): Record<string, string> {
  return {
    NODE_ENV: 'test',
    API_PORT: '3000',
    WEB_ORIGIN: 'http://localhost:5173',
    LOG_LEVEL: 'info',
    DATABASE_URL: 'postgresql://authority:password@localhost:5432/authority',
    REDIS_URL: 'redis://localhost:6379',
    ELASTICSEARCH_URL: 'http://localhost:9200',
    S3_ENDPOINT: 'http://localhost:9000',
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'authority',
    S3_ACCESS_KEY: 'authority',
    S3_SECRET_KEY: 'secret',
    S3_FORCE_PATH_STYLE: 'true',
    SMTP_HOST: 'localhost',
    SMTP_PORT: '1025',
    SMTP_SECURE: 'false',
    SMTP_FROM: 'Authority <noreply@authority.local>',
    CLAMAV_HOST: 'localhost',
    CLAMAV_PORT: '3310',
    JWT_ACCESS_SECRET: 'test-only-jwt-secret-please-change-1234567890',
  };
}

describe('validateEnv', () => {
  it('parses a valid environment', () => {
    const env = validateEnv(validEnv());

    expect(env.API_PORT).toBe(3000);
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
    expect(env.SMTP_SECURE).toBe(false);
    expect(env.SENTRY_DSN).toBeUndefined();
  });

  it('coerces numeric and boolean values', () => {
    const env = validateEnv({
      ...validEnv(),
      API_PORT: '4000',
      S3_FORCE_PATH_STYLE: 'false',
      SMTP_SECURE: 'true',
    });

    expect(env.API_PORT).toBe(4000);
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
    expect(env.SMTP_SECURE).toBe(true);
  });

  it('rejects a database URL with an unsupported protocol', () => {
    expect(() =>
      validateEnv({
        ...validEnv(),
        DATABASE_URL: 'mysql://localhost:3306/authority',
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('rejects a missing required variable', () => {
    const env = validEnv();
    delete env.S3_BUCKET;

    expect(() => validateEnv(env)).toThrow(/S3_BUCKET/);
  });

  it('rejects an invalid origin list', () => {
    expect(() =>
      validateEnv({
        ...validEnv(),
        WEB_ORIGIN: 'http://localhost:5173,not-a-url',
      }),
    ).toThrow(/WEB_ORIGIN/);
  });

  it('rejects SMTP_USER without SMTP_PASSWORD and vice versa', () => {
    expect(() => validateEnv({ ...validEnv(), SMTP_USER: 'mailer' })).toThrow(/SMTP_USER/);
    expect(() => validateEnv({ ...validEnv(), SMTP_PASSWORD: 'secret' })).toThrow(/SMTP_USER/);
    expect(() =>
      validateEnv({ ...validEnv(), SMTP_USER: 'mailer', SMTP_PASSWORD: 'secret' }),
    ).not.toThrow();
    expect(() => validateEnv({ ...validEnv(), SMTP_USER: '', SMTP_PASSWORD: '' })).not.toThrow();
  });

  it('validates MAIL_TOKEN_ENCRYPTION_KEY length and treats empty as unset', () => {
    expect(
      validateEnv({ ...validEnv(), MAIL_TOKEN_ENCRYPTION_KEY: '' }).MAIL_TOKEN_ENCRYPTION_KEY,
    ).toBeUndefined();
    expect(
      validateEnv({ ...validEnv(), MAIL_TOKEN_ENCRYPTION_KEY: 'x'.repeat(32) })
        .MAIL_TOKEN_ENCRYPTION_KEY,
    ).toHaveLength(32);
    expect(() => validateEnv({ ...validEnv(), MAIL_TOKEN_ENCRYPTION_KEY: 'too-short' })).toThrow(
      /MAIL_TOKEN_ENCRYPTION_KEY/,
    );
  });

  it('requires HTTPS WEB_ORIGIN outside localhost in production', () => {
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: PRODUCTION_JWT_ACCESS_SECRET,
        WEB_ORIGIN: 'http://authority.example',
      }),
    ).toThrow(/WEB_ORIGIN/);
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: PRODUCTION_JWT_ACCESS_SECRET,
        WEB_ORIGIN: 'https://authority.example,http://another.example',
      }),
    ).toThrow(/WEB_ORIGIN/);
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: PRODUCTION_JWT_ACCESS_SECRET,
        WEB_ORIGIN: 'https://authority.example',
      }),
    ).not.toThrow();
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: PRODUCTION_JWT_ACCESS_SECRET,
        WEB_ORIGIN: 'http://localhost:8080,http://127.0.0.1:8080,http://[::1]:8080',
      }),
    ).not.toThrow();
  });

  it('allows plain HTTP WEB_ORIGIN outside production', () => {
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'development',
        WEB_ORIGIN: 'http://authority.example',
      }),
    ).not.toThrow();
    expect(() =>
      validateEnv({ ...validEnv(), NODE_ENV: 'test', WEB_ORIGIN: 'http://authority.example' }),
    ).not.toThrow();
  });

  it('rejects development and test JWT defaults in production', () => {
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://authority.example',
        JWT_ACCESS_SECRET: 'dev-only-jwt-access-secret-change-me-please',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://authority.example',
        JWT_ACCESS_SECRET: 'test-only-jwt-secret-please-change-1234567890',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://authority.example',
        JWT_ACCESS_SECRET: PRODUCTION_JWT_ACCESS_SECRET,
      }),
    ).not.toThrow();
  });

  it('requires COOKIE_SECURE=true when WEB_ORIGIN contains HTTPS', () => {
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: PRODUCTION_JWT_ACCESS_SECRET,
        WEB_ORIGIN: 'https://authority.example',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE/);
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'development',
        WEB_ORIGIN: 'http://localhost:5173,https://authority.example',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE/);
    expect(() =>
      validateEnv({
        ...validEnv(),
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: PRODUCTION_JWT_ACCESS_SECRET,
        WEB_ORIGIN: 'https://authority.example',
        COOKIE_SECURE: 'true',
      }),
    ).not.toThrow();
    expect(() =>
      validateEnv({
        ...validEnv(),
        WEB_ORIGIN: 'http://localhost:5173',
        COOKIE_SECURE: 'false',
      }),
    ).not.toThrow();
  });

  it('validates optional ATTACHMENT_URL_SECRET', () => {
    expect(validateEnv({ ...validEnv(), ATTACHMENT_URL_SECRET: '' }).ATTACHMENT_URL_SECRET).toBe(
      undefined,
    );
    expect(
      validateEnv({ ...validEnv(), ATTACHMENT_URL_SECRET: 'a'.repeat(32) }).ATTACHMENT_URL_SECRET,
    ).toHaveLength(32);
    expect(() => validateEnv({ ...validEnv(), ATTACHMENT_URL_SECRET: 'too-short' })).toThrow(
      /ATTACHMENT_URL_SECRET/,
    );
  });

  it('configures PostgreSQL pool and query timeouts with safe bounds', () => {
    const defaults = validateEnv(validEnv());
    expect(defaults.DATABASE_POOL_MAX).toBe(10);
    expect(defaults.DATABASE_CONNECTION_TIMEOUT_MS).toBe(5000);
    expect(defaults.DATABASE_IDLE_TIMEOUT_MS).toBe(30000);
    expect(defaults.DATABASE_QUERY_TIMEOUT_MS).toBe(15000);

    const configured = validateEnv({
      ...validEnv(),
      DATABASE_POOL_MAX: '25',
      DATABASE_CONNECTION_TIMEOUT_MS: '1000',
      DATABASE_IDLE_TIMEOUT_MS: '10000',
      DATABASE_QUERY_TIMEOUT_MS: '60000',
    });
    expect(configured.DATABASE_POOL_MAX).toBe(25);
    expect(configured.DATABASE_QUERY_TIMEOUT_MS).toBe(60000);

    expect(() => validateEnv({ ...validEnv(), DATABASE_POOL_MAX: '0' })).toThrow(
      /DATABASE_POOL_MAX/,
    );
    expect(() => validateEnv({ ...validEnv(), DATABASE_QUERY_TIMEOUT_MS: '50' })).toThrow(
      /DATABASE_QUERY_TIMEOUT_MS/,
    );
  });

  it('defaults and bounds ENTRY_PURGE_POLL_INTERVAL_MS', () => {
    expect(validateEnv(validEnv()).ENTRY_PURGE_POLL_INTERVAL_MS).toBe(60_000);
    expect(
      validateEnv({ ...validEnv(), ENTRY_PURGE_POLL_INTERVAL_MS: '0' })
        .ENTRY_PURGE_POLL_INTERVAL_MS,
    ).toBe(0);
    expect(
      validateEnv({ ...validEnv(), ENTRY_PURGE_POLL_INTERVAL_MS: '3600000' })
        .ENTRY_PURGE_POLL_INTERVAL_MS,
    ).toBe(3_600_000);
    expect(() => validateEnv({ ...validEnv(), ENTRY_PURGE_POLL_INTERVAL_MS: '-1' })).toThrow(
      /ENTRY_PURGE_POLL_INTERVAL_MS/,
    );
    expect(() => validateEnv({ ...validEnv(), ENTRY_PURGE_POLL_INTERVAL_MS: '3600001' })).toThrow(
      /ENTRY_PURGE_POLL_INTERVAL_MS/,
    );
  });

  it('treats an empty SENTRY_DSN as disabled', () => {
    const env = validateEnv({
      ...validEnv(),
      SENTRY_DSN: '',
    });

    expect(env.SENTRY_DSN).toBeUndefined();
  });
});
