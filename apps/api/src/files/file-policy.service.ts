import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import type { Database } from '../auth/auth.types';
import { settings } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import { DEFAULT_FILE_POLICY, FILE_RULES, type FilePolicy } from './file-policy';

const FILE_POLICY_SETTING_KEY = 'file_policy';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

@Injectable()
export class FilePolicyService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async getPolicy(): Promise<FilePolicy> {
    const [setting] = await this.db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, FILE_POLICY_SETTING_KEY))
      .limit(1);

    if (!isRecord(setting?.value)) {
      return DEFAULT_FILE_POLICY;
    }

    const configuredExtensions = Array.isArray(setting.value.allowedExtensions)
      ? setting.value.allowedExtensions
          .filter((extension): extension is string => typeof extension === 'string')
          .map((extension) => {
            const normalized = extension.trim().toLowerCase();
            return normalized.startsWith('.') ? normalized : `.${normalized}`;
          })
      : DEFAULT_FILE_POLICY.allowedExtensions;

    const knownExtensions = new Set(FILE_RULES.map((rule) => rule.extension));
    const allowedExtensions = configuredExtensions.filter((extension) =>
      knownExtensions.has(extension),
    );

    return {
      allowedExtensions,
      maxFileSizeBytes: positiveInteger(
        setting.value.maxFileSizeBytes,
        DEFAULT_FILE_POLICY.maxFileSizeBytes,
      ),
      maxArchiveSizeBytes: positiveInteger(
        setting.value.maxArchiveSizeBytes,
        DEFAULT_FILE_POLICY.maxArchiveSizeBytes,
      ),
    };
  }
}
