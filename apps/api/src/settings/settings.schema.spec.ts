import { describe, expect, it } from 'vitest';

import {
  filePolicySettingsSchema,
  formatSettingsValidationErrors,
  platformSettingsSchema,
} from './settings.schema';

describe('platform settings schema', () => {
  it('provides defaults for the full settings document', () => {
    const settings = platformSettingsSchema.parse({});

    expect(settings.filePolicy.maxFileSizeBytes).toBe(25 * 1024 * 1024);
    expect(settings.filePolicy.maxArchiveSizeBytes).toBe(100 * 1024 * 1024);
    expect(settings.filePolicy.allowedExtensions).toContain('.png');
    expect(settings.limits).toMatchObject({
      maxTagsPerEntry: 10,
      maxTagLength: 50,
      maxRoomParticipants: 200,
      maxRoomsPerUser: 20,
      restoreWindowDays: 30,
      minPasswordLength: 10,
    });
  });

  it('normalizes extensions and rejects unsupported values', () => {
    const normalized = filePolicySettingsSchema.parse({
      allowedExtensions: ['PNG', '.jpg', 'png'],
    });

    expect(normalized.allowedExtensions).toEqual(['.png', '.jpg']);

    const unsupported = filePolicySettingsSchema.safeParse({
      allowedExtensions: ['exe'],
    });

    expect(unsupported.success).toBe(false);

    if (!unsupported.success) {
      expect(formatSettingsValidationErrors(unsupported.error).join(' ')).toContain(
        'Unknown file extension',
      );
    }
  });

  it('applies hard bounds to numeric settings', () => {
    expect(platformSettingsSchema.safeParse({ limits: { maxTagsPerEntry: 0 } }).success).toBe(
      false,
    );
    expect(platformSettingsSchema.safeParse({ limits: { maxTagsPerEntry: 51 } }).success).toBe(
      false,
    );
    expect(platformSettingsSchema.safeParse({ limits: { minPasswordLength: 9 } }).success).toBe(
      false,
    );
    expect(platformSettingsSchema.safeParse({ limits: { minPasswordLength: 129 } }).success).toBe(
      false,
    );
  });
});
