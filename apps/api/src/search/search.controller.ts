import { Controller, Get, Query } from '@nestjs/common';

import { OptionalAuth } from '../auth/access.decorators';
import { SearchQueryDto } from './dto/search.query';
import { SearchService, type SearchResponse } from './search.service';

@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @OptionalAuth()
  @Get()
  run(@Query() query: SearchQueryDto): Promise<SearchResponse> {
    return this.search.search(query);
  }
}
