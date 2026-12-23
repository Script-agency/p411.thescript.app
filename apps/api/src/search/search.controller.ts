import { Controller, Get, Query } from '@nestjs/common';

import { OptionalAuth } from '../auth/access.decorators';
import { SearchQueryDto } from './dto/search.query';
import { SuggestQueryDto } from './dto/suggest.query';
import { SearchService, type SearchResponse } from './search.service';
import { SearchSuggestionService, type SearchSuggestResponse } from './search-suggestion.service';

@Controller('search')
export class SearchController {
  constructor(
    private readonly search: SearchService,
    private readonly suggestions: SearchSuggestionService,
  ) {}

  @OptionalAuth()
  @Get('suggest')
  suggest(@Query() query: SuggestQueryDto): Promise<SearchSuggestResponse> {
    return this.suggestions.getSuggestions(query);
  }

  @OptionalAuth()
  @Get()
  run(@Query() query: SearchQueryDto): Promise<SearchResponse> {
    return this.search.search(query);
  }
}
