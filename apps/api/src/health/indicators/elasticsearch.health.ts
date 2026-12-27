import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService, type HealthIndicatorResult } from '@nestjs/terminus';
import { Client as ElasticsearchClient } from '@elastic/elasticsearch';

import { ELASTICSEARCH_CLIENT } from '../../infrastructure/infrastructure.tokens';
import { ENTRY_INDEX_ALIAS, ENTRY_INDEX_NAME } from '../../search/entry-index.definition';

function isNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const meta = 'meta' in error ? (error as { meta?: { statusCode?: number } }).meta : undefined;
  const statusCode =
    'statusCode' in error ? (error as { statusCode?: number }).statusCode : undefined;

  return (meta?.statusCode ?? statusCode) === 404;
}

@Injectable()
export class ElasticsearchHealthIndicator {
  constructor(
    @Inject(ELASTICSEARCH_CLIENT) private readonly elasticsearch: ElasticsearchClient,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);

    try {
      const result = await this.elasticsearch.cluster.health(
        {},
        { requestTimeout: 3000, maxRetries: 0 },
      );

      if (result.status === 'red') {
        return indicator.down({ message: 'Elasticsearch cluster is red' });
      }

      let aliasTargets: Record<string, unknown>;

      try {
        aliasTargets = (await this.elasticsearch.indices.getAlias(
          { name: ENTRY_INDEX_ALIAS },
          { requestTimeout: 3000, maxRetries: 0 },
        )) as Record<string, unknown>;
      } catch (error) {
        if (isNotFound(error)) {
          let concreteConflict = false;

          try {
            concreteConflict = await this.elasticsearch.indices.exists(
              { index: ENTRY_INDEX_ALIAS },
              { requestTimeout: 3000, maxRetries: 0 },
            );
          } catch {
            concreteConflict = false;
          }

          return indicator.down({
            message: concreteConflict
              ? `Concrete index "${ENTRY_INDEX_ALIAS}" conflicts with the expected alias`
              : `Search alias "${ENTRY_INDEX_ALIAS}" is missing`,
          });
        }

        return indicator.down({ message: 'Search index alias is unavailable' });
      }

      const targets = Object.keys(aliasTargets);

      if (!targets.includes(ENTRY_INDEX_NAME)) {
        return indicator.down({
          message: `Search alias "${ENTRY_INDEX_ALIAS}" does not point to "${ENTRY_INDEX_NAME}"`,
          targets,
        });
      }

      return indicator.up({
        clusterStatus: result.status,
        index: ENTRY_INDEX_NAME,
        alias: ENTRY_INDEX_ALIAS,
      });
    } catch {
      return indicator.down({ message: 'Elasticsearch is unavailable' });
    }
  }
}
