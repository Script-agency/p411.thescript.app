import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';

import { Roles } from '../auth/access.decorators';
import { MergeTagsDto } from './dto/merge-tags.dto';
import { UpdateTagDto } from './dto/update-tag.dto';
import { TagsService, type TagResponse } from './tags.service';

@Controller('admin/tags')
@Roles('admin')
export class AdminTagsController {
  constructor(private readonly tags: TagsService) {}

  @Patch(':id')
  rename(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTagDto,
  ): Promise<TagResponse> {
    return this.tags.rename(id, dto);
  }

  @Post('merge')
  @HttpCode(200)
  merge(@Body() dto: MergeTagsDto): Promise<TagResponse> {
    return this.tags.merge(dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    return this.tags.remove(id);
  }
}
