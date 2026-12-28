import { Module } from '@nestjs/common';

import { SettingsModule } from '../settings/settings.module';
import { SearchController } from './search.controller';
import { SearchIndexerService } from './search-indexer.service';
import { SearchIndexService } from './search-index.service';
import { SearchService } from './search.service';
import { SearchSuggestionService } from './search-suggestion.service';

@Module({
  imports: [SettingsModule],
  controllers: [SearchController],
  providers: [SearchIndexService, SearchIndexerService, SearchService, SearchSuggestionService],
  exports: [SearchIndexService, SearchIndexerService],
})
export class SearchModule {}
