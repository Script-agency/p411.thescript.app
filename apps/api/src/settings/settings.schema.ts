import { z } from 'zod';

import { DEFAULT_FILE_POLICY, FILE_RULES } from '../files/file-policy';
import {
  DEFAULT_MAX_ROOM_PARTICIPANTS,
  DEFAULT_MAX_ROOMS_PER_USER,
  DEFAULT_MAX_TAG_LENGTH,
  DEFAULT_MAX_TAGS_PER_ENTRY,
  DEFAULT_MIN_PASSWORD_LENGTH,
  DEFAULT_RESTORE_WINDOW_DAYS,
  MAX_ARCHIVE_SIZE_SETTING_BYTES,
  MAX_FILE_SIZE_SETTING_BYTES,
  MAX_MAX_ROOM_PARTICIPANTS,
  MAX_MAX_ROOMS_PER_USER,
  MAX_MAX_TAG_LENGTH,
  MAX_MAX_TAGS_PER_ENTRY,
  MAX_MIN_PASSWORD_LENGTH,
  MAX_RESTORE_WINDOW_DAYS,
} from './settings.constants';

const knownExtensions = new Set(FILE_RULES.map((rule) => rule.extension));

function normalizeExtensions(values: string[]): string[] {
  return [
    ...new Set(
      values
        .map((value) => {
          const normalized = value.trim().toLowerCase();

          if (!normalized) {
            return '';
          }

          return normalized.startsWith('.') ? normalized : `.${normalized}`;
        })
        .filter(Boolean),
    ),
  ];
}

const allowedExtensionsField = z
  .array(z.string().max(20))
  .max(100)
  .transform(normalizeExtensions)
  .refine((values) => values.length > 0, {
    message: 'At least one allowed extension is required',
  })
  .refine((values) => values.every((extension) => knownExtensions.has(extension)), {
    message: 'Unknown file extension',
  });

const maxFileSizeField = z
  .number()
  .int()
  .min(1)
  .max(MAX_FILE_SIZE_SETTING_BYTES, {
    message: `maxFileSizeBytes must be at most ${MAX_FILE_SIZE_SETTING_BYTES}`,
  });

const maxArchiveSizeField = z
  .number()
  .int()
  .min(1)
  .max(MAX_ARCHIVE_SIZE_SETTING_BYTES, {
    message: `maxArchiveSizeBytes must be at most ${MAX_ARCHIVE_SIZE_SETTING_BYTES}`,
  });

const maxTagsPerEntryField = z
  .number()
  .int()
  .min(1)
  .max(MAX_MAX_TAGS_PER_ENTRY, {
    message: `maxTagsPerEntry must be at most ${MAX_MAX_TAGS_PER_ENTRY}`,
  });

const maxTagLengthField = z
  .number()
  .int()
  .min(1)
  .max(MAX_MAX_TAG_LENGTH, {
    message: `maxTagLength must be at most ${MAX_MAX_TAG_LENGTH}`,
  });

const maxRoomParticipantsField = z
  .number()
  .int()
  .min(1)
  .max(MAX_MAX_ROOM_PARTICIPANTS, {
    message: `maxRoomParticipants must be at most ${MAX_MAX_ROOM_PARTICIPANTS}`,
  });

const maxRoomsPerUserField = z
  .number()
  .int()
  .min(1)
  .max(MAX_MAX_ROOMS_PER_USER, {
    message: `maxRoomsPerUser must be at most ${MAX_MAX_ROOMS_PER_USER}`,
  });

const restoreWindowDaysField = z
  .number()
  .int()
  .min(1)
  .max(MAX_RESTORE_WINDOW_DAYS, {
    message: `restoreWindowDays must be at most ${MAX_RESTORE_WINDOW_DAYS}`,
  });

const minPasswordLengthField = z
  .number()
  .int()
  .min(DEFAULT_MIN_PASSWORD_LENGTH, {
    message: `minPasswordLength must be at least ${DEFAULT_MIN_PASSWORD_LENGTH}`,
  })
  .max(MAX_MIN_PASSWORD_LENGTH, {
    message: `minPasswordLength must be at most ${MAX_MIN_PASSWORD_LENGTH}`,
  });

export const filePolicySettingsSchema = z
  .object({
    allowedExtensions: allowedExtensionsField.default(DEFAULT_FILE_POLICY.allowedExtensions),
    maxFileSizeBytes: maxFileSizeField.default(DEFAULT_FILE_POLICY.maxFileSizeBytes),
    maxArchiveSizeBytes: maxArchiveSizeField.default(DEFAULT_FILE_POLICY.maxArchiveSizeBytes),
  })
  .strict();

export const platformLimitsSettingsSchema = z
  .object({
    maxTagsPerEntry: maxTagsPerEntryField.default(DEFAULT_MAX_TAGS_PER_ENTRY),
    maxTagLength: maxTagLengthField.default(DEFAULT_MAX_TAG_LENGTH),
    maxRoomParticipants: maxRoomParticipantsField.default(DEFAULT_MAX_ROOM_PARTICIPANTS),
    maxRoomsPerUser: maxRoomsPerUserField.default(DEFAULT_MAX_ROOMS_PER_USER),
    restoreWindowDays: restoreWindowDaysField.default(DEFAULT_RESTORE_WINDOW_DAYS),
    minPasswordLength: minPasswordLengthField.default(DEFAULT_MIN_PASSWORD_LENGTH),
  })
  .strict();

const platformSettingsBaseSchema = z
  .object({
    filePolicy: filePolicySettingsSchema.optional(),
    limits: platformLimitsSettingsSchema.optional(),
  })
  .strict();

export const platformSettingsSchema = platformSettingsBaseSchema.transform((value) => ({
  filePolicy: value.filePolicy ?? filePolicySettingsSchema.parse({}),
  limits: value.limits ?? platformLimitsSettingsSchema.parse({}),
}));

export const platformSettingsPatchSchema = z
  .object({
    filePolicy: z
      .object({
        allowedExtensions: allowedExtensionsField.optional(),
        maxFileSizeBytes: maxFileSizeField.optional(),
        maxArchiveSizeBytes: maxArchiveSizeField.optional(),
      })
      .strict()
      .optional(),
    limits: z
      .object({
        maxTagsPerEntry: maxTagsPerEntryField.optional(),
        maxTagLength: maxTagLengthField.optional(),
        maxRoomParticipants: maxRoomParticipantsField.optional(),
        maxRoomsPerUser: maxRoomsPerUserField.optional(),
        restoreWindowDays: restoreWindowDaysField.optional(),
        minPasswordLength: minPasswordLengthField.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type FilePolicySettings = z.infer<typeof filePolicySettingsSchema>;
export type PlatformLimitsSettings = z.infer<typeof platformLimitsSettingsSchema>;
export type PlatformSettings = z.infer<typeof platformSettingsSchema>;
export type PlatformSettingsPatch = z.infer<typeof platformSettingsPatchSchema>;

export function formatSettingsValidationErrors(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.join('.');

    return path ? `${path}: ${issue.message}` : issue.message;
  });
}
