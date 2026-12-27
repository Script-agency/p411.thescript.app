import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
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

function errorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const meta = 'meta' in error ? (error as { meta?: { statusCode?: number } }).meta : undefined;
  const statusCode =
    'statusCode' in error ? (error as { statusCode?: number }).statusCode : undefined;

  return typeof meta?.statusCode === 'number' ? meta.statusCode : statusCode;
}

function isResourceAlreadyExists(error: unknown): boolean {
  if (errorStatus(error) !== 400 && errorStatus(error) !== 409) {
    return false;
  }

  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const body = 'body' in error ? (error as { body?: unknown }).body : undefined;

  if (typeof body === 'object' && body !== null) {
    const errorType =
      'error' in body ? (body as { error?: { type?: unknown } }).error?.type : undefined;

    if (errorType === 'resource_already_exists_exception') {
      return true;
    }
  }

  return error instanceof Error && error.message.includes('resource_already_exists_exception');
}

@Injectable()
export class SearchIndexService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SearchIndexService.name);

  constructor(@Inject(ELASTICSEARCH_CLIENT) private readonly client: Client) {}

  async onApplicationBootstrap(): Promise<void> {
    const result = await this.ensureIndex();

    this.logger.log(
      `Search index is ready: ${result.indexName} (alias ${result.alias}, created=${result.created})`,
    );
  }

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

    const aliasExists = await this.client.indices.existsAlias({
      name: ENTRY_INDEX_ALIAS,
    });

    if (!aliasExists) {
      // Elasticsearch auto-creates a concrete index when a document is written
      // through a missing alias. Such an index occupies the alias name and
      // cannot be converted to an alias in place, so fail fast with guidance.
      const concreteConflict = await this.client.indices.exists({
        index: ENTRY_INDEX_ALIAS,
      });

      if (concreteConflict) {
        throw new Error(
          `Concrete Elasticsearch index "${ENTRY_INDEX_ALIAS}" conflicts with the expected alias. ` +
            `Reindex its documents into "${ENTRY_INDEX_NAME}", delete the concrete index, and restart.`,
        );
      }
    }

    const indexExists = await this.client.indices.exists({
      index: ENTRY_INDEX_NAME,
    });
    let created = false;

    if (!indexExists) {
      try {
        await this.client.indices.create({
          index: ENTRY_INDEX_NAME,
          settings: ENTRY_INDEX_SETTINGS,
          mappings: ENTRY_INDEX_MAPPINGS,
        });
        created = true;
      } catch (error) {
        if (!isResourceAlreadyExists(error)) {
          throw error;
        }
      }
    }

    if (!aliasExists) {
      try {
        await this.client.indices.putAlias({
          index: ENTRY_INDEX_NAME,
          name: ENTRY_INDEX_ALIAS,
        });
      } catch (error) {
        const aliasCreatedByAnotherProcess = await this.client.indices.existsAlias({
          name: ENTRY_INDEX_ALIAS,
        });

        if (!aliasCreatedByAnotherProcess) {
          throw error;
        }
      }
    }

    return {
      indexName: ENTRY_INDEX_NAME,
      alias: ENTRY_INDEX_ALIAS,
      created,
    };
  }
}
