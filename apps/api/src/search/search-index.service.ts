import { Inject, Injectable } from '@nestjs/common';
import type { Client } from '@elastic/elasticsearch';

import { ELASTICSEARCH_CLIENT } from '../infrastructure/infrastructure.tokens';
import {
  ENTRY_INDEX_ALIAS,
  ENTRY_INDEX_MAPPINGS,
  ENTRY_INDEX_NAME,
  ENTRY_INDEX_SETTINGS,
  ENTRY_INDEX_TEMPLATE,
} from './entry-index.definition';

export type EnsureSearchIndexResult = {
  indexName: string;
  alias: string;
  created: boolean;
};

@Injectable()
export class SearchIndexService {
  constructor(@Inject(ELASTICSEARCH_CLIENT) private readonly client: Client) {}

  async ensureIndex(): Promise<EnsureSearchIndexResult> {
    await this.client.indices.putIndexTemplate({
      name: ENTRY_INDEX_TEMPLATE.name,
      index_patterns: ENTRY_INDEX_TEMPLATE.index_patterns,
      priority: ENTRY_INDEX_TEMPLATE.priority,
      template: {
        settings: ENTRY_INDEX_SETTINGS,
        mappings: ENTRY_INDEX_MAPPINGS,
      },
    });

    const indexExists = await this.client.indices.exists({
      index: ENTRY_INDEX_NAME,
    });

    if (!indexExists) {
      await this.client.indices.create({
        index: ENTRY_INDEX_NAME,
        settings: ENTRY_INDEX_SETTINGS,
        mappings: ENTRY_INDEX_MAPPINGS,
      });
    }

    const aliasExists = await this.client.indices.existsAlias({
      name: ENTRY_INDEX_ALIAS,
    });

    if (!aliasExists) {
      await this.client.indices.putAlias({
        index: ENTRY_INDEX_NAME,
        name: ENTRY_INDEX_ALIAS,
      });
    }

    return {
      indexName: ENTRY_INDEX_NAME,
      alias: ENTRY_INDEX_ALIAS,
      created: !indexExists,
    };
  }
}
