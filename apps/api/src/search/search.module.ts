import { Module } from '@nestjs/common';

import { SearchController } from './search.controller';
import { SearchIndexerService } from './search-indexer.service';
import { SearchIndexService } from './search-index.service';
import { SearchService } from './search.service';

@Module({
  controllers: [SearchController],
  providers: [SearchIndexService, SearchIndexerService, SearchService],
  exports: [SearchIndexService, SearchIndexerService],
})
export class SearchModule {}
