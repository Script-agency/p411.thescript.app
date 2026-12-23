import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService, type HealthIndicatorResult } from '@nestjs/terminus';
import { Client as ElasticsearchClient } from '@elastic/elasticsearch';

import { ELASTICSEARCH_CLIENT } from '../../infrastructure/infrastructure.tokens';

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

      return indicator.up({ clusterStatus: result.status });
    } catch {
      return indicator.down({ message: 'Elasticsearch is unavailable' });
    }
  }
}
