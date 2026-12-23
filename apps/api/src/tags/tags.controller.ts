import { Controller, Get, Query } from '@nestjs/common';

import { Public } from '../auth/access.decorators';
import { TagsQueryDto } from './dto/tags-query.dto';
import { TagsService, type TagResponse } from './tags.service';

@Controller('tags')
@Public()
export class TagsController {
  constructor(private readonly tags: TagsService) {}

  @Get()
  list(@Query() query: TagsQueryDto): Promise<{ items: TagResponse[] }> {
    return this.tags.list(query.q);
  }

  @Get('autocomplete')
  autocomplete(@Query() query: TagsQueryDto): Promise<{ items: TagResponse[] }> {
    return this.tags.autocomplete(query.q);
  }
}
