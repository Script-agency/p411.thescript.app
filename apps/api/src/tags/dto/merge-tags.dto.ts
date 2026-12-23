import { IsUUID } from 'class-validator';

export class MergeTagsDto {
  @IsUUID()
  sourceTagId!: string;

  @IsUUID()
  targetTagId!: string;
}
