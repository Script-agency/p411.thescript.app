import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';

import { ENTRY_STATUSES, ENTRY_TYPES, type EntryStatus, type EntryType } from '../entries.types';

export class ListMyEntriesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 20;

  @IsOptional()
  @Matches(/^(createdAt|updatedAt|publishedAt):(asc|desc)$/)
  sort = 'updatedAt:desc';

  @IsOptional()
  @IsIn(ENTRY_STATUSES)
  status?: EntryStatus;

  @IsOptional()
  @IsIn(ENTRY_TYPES)
  type?: EntryType;
}
