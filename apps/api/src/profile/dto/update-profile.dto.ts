import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

import { AVATAR_URL_MAX_LENGTH, AVATAR_URL_PATTERN } from '../profile.avatar-validation';

export type UserTheme = 'system' | 'light' | 'dark';

export class UpdateProfileDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  displayName?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(AVATAR_URL_MAX_LENGTH)
  @Matches(AVATAR_URL_PATTERN, {
    message: 'avatarUrl must reference an uploaded avatar',
  })
  avatarUrl?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(120)
  jobTitle?: string | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(200)
  stack?: string | null;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsIn(['system', 'light', 'dark'])
  theme?: UserTheme;
}
