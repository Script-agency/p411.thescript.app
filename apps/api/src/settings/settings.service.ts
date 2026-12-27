import { createHash } from 'node:crypto';

import { BadRequestException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { eq, inArray, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';

import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { AuditService, type AuditRequestContext } from '../audit/audit.service';
import type { Database } from '../auth/auth.types';
import type { Env } from '../config/env.schema';
import { settings } from '../database/schema';
import { ensureRedisConnected } from '../common/redis/redis-connection';
import type { FilePolicy } from '../files/file-policy';
import { DRIZZLE, REDIS_CLIENT } from '../infrastructure/infrastructure.tokens';
import {
  LEGACY_FILE_POLICY_KEY,
  SETTINGS_CACHE_TTL_SECONDS,
  SETTINGS_KEY_PLATFORM,
} from './settings.constants';
import {
  filePolicySettingsSchema,
  formatSettingsValidationErrors,
  platformSettingsPatchSchema,
  platformSettingsSchema,
  type FilePolicySettings,
  type PlatformLimitsSettings,
  type PlatformSettings,
  type PlatformSettingsPatch,
} from './settings.schema';

const SETTINGS_CACHE_NAMESPACE = 'authority';
const SETTINGS_ADVISORY_LOCK = 'authority:settings';

function definedSection<T extends object>(section: T | undefined): Partial<T> {
  if (!section) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(section).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

function hasSectionValues(section: object | undefined): boolean {
  return (
    Boolean(section) &&
    Object.values(section as Record<string, unknown>).some((value) => value !== undefined)
  );
}

function patchHasValues(patch: PlatformSettingsPatch): boolean {
  return hasSectionValues(patch.filePolicy) || hasSectionValues(patch.limits);
}

function diffPlatformSettings(current: PlatformSettings, next: PlatformSettings): string[] {
  const changes: string[] = [];

  if (
    JSON.stringify(current.filePolicy.allowedExtensions) !==
    JSON.stringify(next.filePolicy.allowedExtensions)
  ) {
    changes.push('filePolicy.allowedExtensions');
  }

  for (const field of ['maxFileSizeBytes', 'maxArchiveSizeBytes'] as const) {
    if (current.filePolicy[field] !== next.filePolicy[field]) {
      changes.push(`filePolicy.${field}`);
    }
  }

  for (const field of [
    'maxTagsPerEntry',
    'maxTagLength',
    'maxRoomParticipants',
    'maxRoomsPerUser',
    'restoreWindowDays',
    'minPasswordLength',
  ] as const) {
    if (current.limits[field] !== next.limits[field]) {
      changes.push(`limits.${field}`);
    }
  }

  return changes;
}

@Injectable()
export class SettingsService implements OnModuleInit {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.ensureDefaults();
  }

  async getSettings(): Promise<PlatformSettings> {
    const cacheKey = this.settingsCacheKey();
    const cached = await this.readCache(cacheKey);

    if (cached) {
      return cached;
    }

    const [row] = await this.db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, SETTINGS_KEY_PLATFORM))
      .limit(1);
    const parsed = row ? platformSettingsSchema.safeParse(row.value) : null;
    const result = parsed?.success ? parsed.data : this.defaultSettings();

    await this.writeCache(cacheKey, result);
    return result;
  }

  async getFilePolicy(): Promise<FilePolicy> {
    return (await this.getSettings()).filePolicy;
  }

  async updateSettings(
    input: unknown,
    actorId: string,
    context: AuditRequestContext = {},
  ): Promise<PlatformSettings> {
    const patchResult = platformSettingsPatchSchema.safeParse(input);

    if (!patchResult.success) {
      throw this.invalidSettings(patchResult.error);
    }

    const patch = patchResult.data;

    if (!patchHasValues(patch)) {
      throw new BadRequestException({
        code: 'EMPTY_SETTINGS_UPDATE',
        detail: 'At least one setting is required',
      });
    }

    const filePolicyPatch = definedSection(patch.filePolicy) as Partial<FilePolicySettings>;
    const limitsPatch = definedSection(patch.limits) as Partial<PlatformLimitsSettings>;

    const updated = await this.db.transaction(async (transaction) => {
      await transaction.execute(
        sql`select pg_advisory_xact_lock(hashtext(${SETTINGS_ADVISORY_LOCK})::bigint)`,
      );

      const [row] = await transaction
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, SETTINGS_KEY_PLATFORM))
        .limit(1);
      const current = row ? this.parseStoredSettings(row.value) : this.defaultSettings();

      const nextResult = platformSettingsSchema.safeParse({
        filePolicy: { ...current.filePolicy, ...filePolicyPatch },
        limits: { ...current.limits, ...limitsPatch },
      });

      if (!nextResult.success) {
        throw this.invalidSettings(nextResult.error);
      }

      const next = nextResult.data;
      const changes = diffPlatformSettings(current, next);

      if (changes.length === 0) {
        return { next, changed: false };
      }

      const now = new Date();

      await transaction
        .insert(settings)
        .values({
          key: SETTINGS_KEY_PLATFORM,
          value: next,
          updatedBy: actorId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: settings.key,
          set: {
            value: next,
            updatedBy: actorId,
            updatedAt: now,
          },
        });

      await this.audit.record(
        {
          actorId,
          action: AUDIT_ACTIONS.SETTINGS_UPDATED,
          targetType: 'settings',
          targetId: SETTINGS_KEY_PLATFORM,
          metadata: { changes },
          ip: context.ip,
          userAgent: context.userAgent,
        },
        transaction,
      );

      return { next, changed: true };
    });

    if (updated.changed) {
      await this.invalidateCache();
    }

    return updated.next;
  }

  private async ensureDefaults(): Promise<void> {
    const rows = await this.db
      .select({ key: settings.key, value: settings.value })
      .from(settings)
      .where(inArray(settings.key, [SETTINGS_KEY_PLATFORM, LEGACY_FILE_POLICY_KEY]));
    const platformRow = rows.find((row) => row.key === SETTINGS_KEY_PLATFORM);
    const legacyRow = rows.find((row) => row.key === LEGACY_FILE_POLICY_KEY);

    if (platformRow) {
      if (legacyRow) {
        await this.db.delete(settings).where(eq(settings.key, LEGACY_FILE_POLICY_KEY));
      }

      return;
    }

    const base = this.defaultSettings();
    let filePolicy = base.filePolicy;

    if (legacyRow) {
      const legacy = filePolicySettingsSchema.safeParse(legacyRow.value);

      if (legacy.success) {
        filePolicy = legacy.data;
      }
    }

    await this.db.transaction(async (transaction) => {
      await transaction
        .insert(settings)
        .values({
          key: SETTINGS_KEY_PLATFORM,
          value: { ...base, filePolicy },
          updatedAt: new Date(),
        })
        .onConflictDoNothing();

      if (legacyRow) {
        await transaction.delete(settings).where(eq(settings.key, LEGACY_FILE_POLICY_KEY));
      }
    });
  }

  private defaultSettings(): PlatformSettings {
    return platformSettingsSchema.parse({
      limits: {
        restoreWindowDays: this.config.get('ENTRY_RESTORE_WINDOW_DAYS', { infer: true }),
      },
    });
  }

  private parseStoredSettings(value: unknown): PlatformSettings {
    const parsed = platformSettingsSchema.safeParse(value);
    return parsed.success ? parsed.data : this.defaultSettings();
  }

  private invalidSettings(error: Parameters<typeof formatSettingsValidationErrors>[0]) {
    return new BadRequestException({
      code: 'INVALID_SETTINGS',
      detail: 'Some settings are invalid',
      errors: formatSettingsValidationErrors(error),
    });
  }

  private settingsCacheKey(): string {
    const databaseUrl = this.config.get('DATABASE_URL', { infer: true });
    const databaseFingerprint = createHash('sha256').update(databaseUrl).digest('hex').slice(0, 12);

    return `${SETTINGS_CACHE_NAMESPACE}:settings:${databaseFingerprint}:platform:v1`;
  }

  private async connectRedis(): Promise<void> {
    await ensureRedisConnected(this.redis);
  }

  private async readCache(cacheKey: string): Promise<PlatformSettings | null> {
    try {
      await this.connectRedis();
      const raw = await this.redis.get(cacheKey);

      if (!raw) {
        return null;
      }

      const parsed = platformSettingsSchema.safeParse(JSON.parse(raw));

      if (parsed.success) {
        return parsed.data;
      }

      await this.redis.del(cacheKey).catch(() => undefined);
    } catch {
      // Cache is an optimization; the database remains the source of truth.
    }

    return null;
  }

  private async writeCache(cacheKey: string, value: PlatformSettings): Promise<void> {
    try {
      await this.connectRedis();
      await this.redis.set(cacheKey, JSON.stringify(value), 'EX', SETTINGS_CACHE_TTL_SECONDS);
    } catch {
      // Cache is an optimization; the database remains the source of truth.
    }
  }

  private async invalidateCache(): Promise<void> {
    try {
      await this.connectRedis();
      await this.redis.del(this.settingsCacheKey());
    } catch {
      // TTL limits staleness if Redis is temporarily unavailable.
    }
  }
}
