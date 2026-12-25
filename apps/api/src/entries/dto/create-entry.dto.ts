import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

import {
  ENTRY_TYPES,
  MAX_ENTRY_TAGS_CEILING,
  MAX_TAG_LENGTH,
  type EntryType,
} from '../entries.types';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function normalizeTagArray(value: unknown): unknown {
  return Array.isArray(value)
    ? value.map((tag) => (typeof tag === 'string' ? tag.trim().replace(/\s+/g, ' ') : tag))
    : value;
}

export class CreateEntryDto {
  @IsIn(ENTRY_TYPES)
  type!: EntryType;

  @Transform(({ value }: { value: unknown }) => trimString(value))
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title!: string;

  @Transform(({ value }: { value: unknown }) => trimString(value))
  @IsString()
  @MaxLength(2000)
  description!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200_000)
  bodyMd?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => trimString(value))
  @IsString()
  @MaxLength(50)
  language?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeTagArray(value))
  @IsArray()
  @ArrayMaxSize(MAX_ENTRY_TAGS_CEILING)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(MAX_TAG_LENGTH, { each: true })
  tags?: string[];
}
