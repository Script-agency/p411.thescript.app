import { Module } from '@nestjs/common';

import { SearchIndexerService } from './search-indexer.service';
import { SearchIndexService } from './search-index.service';

@Module({
  providers: [SearchIndexService, SearchIndexerService],
  exports: [SearchIndexService, SearchIndexerService],
})
export class SearchModule {}
