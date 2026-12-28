import { z } from 'zod';

import { insecureWebOrigins } from '../common/security/web-origin-policy';

const booleanString = (defaultValue: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(defaultValue)
    .transform((value) => value === 'true');

const port = z.coerce.number().int().min(1).max(65535);

const INSECURE_PRODUCTION_JWT_SECRETS = new Set([
  'dev-only-jwt-access-secret-change-me-please',
  'test-only-jwt-secret-please-change-1234567890',
]);

function isValidUrl(value: string): boolean {
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}

function hasHttpsOrigin(originList: string): boolean {
  return originList
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .some((origin) => {
      try {
        return new URL(origin).protocol === 'https:';
      } catch {
        return false;
      }
    });
}

function urlWithProtocols(protocols: string[], label: string) {
  return z.string().refine(
    (value) => {
      if (!isValidUrl(value)) {
        return false;
      }

      return protocols.includes(new URL(value).protocol);
    },
    { message: `${label} must be a valid URL with protocol ${protocols.join(' or ')}` },
  );
}

const optionalUrl = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().refine(isValidUrl, { message: 'Must be a valid URL' }).optional(),
);

const optionalString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().min(1).optional(),
);

const mailTokenEncryptionKey = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z
    .string()
    .min(32, { message: 'MAIL_TOKEN_ENCRYPTION_KEY must be at least 32 characters' })
    .optional(),
);

const originList = z
  .string()
  .default('http://localhost:5173')
  .refine(
    (value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
        .every((origin) => isValidUrl(origin)),
    { message: 'WEB_ORIGIN must contain comma-separated valid URLs' },
  );

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: port.default(3000),
    WEB_ORIGIN: originList,
    COOKIE_SECURE: booleanString('true'),
    TRUST_PROXY: booleanString('false'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    RATE_LIMIT_GLOBAL_PER_MINUTE: z.coerce.number().int().positive().default(300),
    AUTH_RATE_LIMIT_REGISTER_PER_HOUR: z.coerce.number().int().positive().default(20),
    AUTH_RATE_LIMIT_LOGIN_PER_HOUR: z.coerce.number().int().positive().default(30),
    AUTH_RATE_LIMIT_RESEND_PER_HOUR: z.coerce.number().int().positive().default(5),
    AUTH_LOGIN_MAX_FAILURES: z.coerce.number().int().positive().default(5),
    AUTH_LOGIN_BASE_BLOCK_SECONDS: z.coerce.number().int().positive().default(60),
    AUTH_LOGIN_MAX_BLOCK_SECONDS: z.coerce.number().int().positive().default(3600),
    AUTH_LOGIN_FAILURE_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
    ENTRY_RESTORE_WINDOW_DAYS: z.coerce.number().int().positive().max(365).default(30),
    EMAIL_VERIFICATION_TTL_MINUTES: z.coerce
      .number()
      .int()
      .positive()
      .default(24 * 60),
    AUTH_RATE_LIMIT_PASSWORD_FORGOT_PER_HOUR: z.coerce.number().int().positive().default(5),
    AUTH_RATE_LIMIT_PASSWORD_RESET_PER_HOUR: z.coerce.number().int().positive().default(20),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().default(60),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_ACCESS_TTL_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .max(15 * 60)
      .default(15 * 60),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().max(365).default(30),
    ATTACHMENT_URL_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(300),
    ATTACHMENT_URL_SECRET: optionalString,

    DATABASE_URL: urlWithProtocols(['postgres:', 'postgresql:'], 'DATABASE_URL'),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(5000),
    DATABASE_IDLE_TIMEOUT_MS: z.coerce.number().int().min(100).max(300_000).default(30_000),
    DATABASE_QUERY_TIMEOUT_MS: z.coerce.number().int().min(100).max(120_000).default(15_000),
    REDIS_URL: urlWithProtocols(['redis:', 'rediss:'], 'REDIS_URL'),
    ELASTICSEARCH_URL: urlWithProtocols(['http:', 'https:'], 'ELASTICSEARCH_URL'),
    SEARCH_OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(0).max(60_000).default(1000),
    ENTRY_PURGE_POLL_INTERVAL_MS: z.coerce.number().int().min(0).max(3_600_000).default(60_000),

    S3_ENDPOINT: urlWithProtocols(['http:', 'https:'], 'S3_ENDPOINT'),
    S3_REGION: z.string().min(1).default('us-east-1'),
    S3_BUCKET: z.string().min(1),
    S3_ACCESS_KEY: z.string().min(1),
    S3_SECRET_KEY: z.string().min(1),
    S3_FORCE_PATH_STYLE: booleanString('true'),

    SMTP_HOST: z.string().min(1),
    SMTP_PORT: port,
    SMTP_SECURE: booleanString('false'),
    SMTP_FROM: z.string().min(1),
    SMTP_USER: optionalString,
    SMTP_PASSWORD: optionalString,
    MAIL_TOKEN_ENCRYPTION_KEY: mailTokenEncryptionKey,

    CLAMAV_HOST: z.string().min(1),
    CLAMAV_PORT: port,

    CAPTCHA_PROVIDER: z.enum(['none', 'hcaptcha', 'yandex']).default('none'),
    CAPTCHA_SECRET: optionalString,
    CAPTCHA_VERIFY_URL: optionalUrl,

    SENTRY_DSN: optionalUrl,
    SENTRY_ENVIRONMENT: optionalString,
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.1),
  })
  .superRefine((env, ctx) => {
    if ((env.SMTP_USER === undefined) !== (env.SMTP_PASSWORD === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_USER'],
        message: 'SMTP_USER and SMTP_PASSWORD must be provided together',
      });
    }

    if (env.NODE_ENV === 'production' && insecureWebOrigins(env.WEB_ORIGIN).length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['WEB_ORIGIN'],
        message: 'WEB_ORIGIN must use HTTPS outside localhost in production',
      });
    }

    if (
      env.NODE_ENV === 'production' &&
      INSECURE_PRODUCTION_JWT_SECRETS.has(env.JWT_ACCESS_SECRET)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET must not use a development or test default in production',
      });
    }

    if (!env.COOKIE_SECURE && hasHttpsOrigin(env.WEB_ORIGIN)) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE must be true when WEB_ORIGIN includes an HTTPS origin',
      });
    }

    if (
      env.ATTACHMENT_URL_SECRET !== undefined &&
      env.ATTACHMENT_URL_SECRET.trim().length > 0 &&
      env.ATTACHMENT_URL_SECRET.length < 32
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['ATTACHMENT_URL_SECRET'],
        message: 'ATTACHMENT_URL_SECRET must be at least 32 characters when set',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => {
        const key = issue.path.length > 0 ? issue.path.join('.') : 'env';
        return `${key}: ${issue.message}`;
      })
      .join('; ');

    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return parsed.data;
}
