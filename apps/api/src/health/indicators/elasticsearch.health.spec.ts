import type { Client } from '@elastic/elasticsearch';
import type { HealthIndicatorService } from '@nestjs/terminus';
import { describe, expect, it, vi } from 'vitest';

import { ENTRY_INDEX_ALIAS, ENTRY_INDEX_NAME } from '../../search/entry-index.definition';
import { ElasticsearchHealthIndicator } from './elasticsearch.health';

function healthServiceStub() {
  return {
    check: () => ({
      up: (details?: Record<string, unknown>) => ({ elasticsearch: { status: 'up', ...details } }),
      down: (details?: Record<string, unknown>) => ({
        elasticsearch: { status: 'down', ...details },
      }),
    }),
  } as unknown as HealthIndicatorService;
}

describe('ElasticsearchHealthIndicator', () => {
  it('reports up when the cluster and search alias are healthy', async () => {
    const client = {
      cluster: { health: vi.fn(async () => ({ status: 'green' })) },
      indices: {
        getAlias: vi.fn(async () => ({ [ENTRY_INDEX_NAME]: { aliases: { entries: {} } } })),
        exists: vi.fn(async () => false),
      },
    };
    const indicator = new ElasticsearchHealthIndicator(
      client as unknown as Client,
      healthServiceStub(),
    );

    await expect(indicator.isHealthy('elasticsearch')).resolves.toEqual({
      elasticsearch: {
        status: 'up',
        clusterStatus: 'green',
        index: ENTRY_INDEX_NAME,
        alias: ENTRY_INDEX_ALIAS,
      },
    });
  });

  it('reports down when the alias is missing', async () => {
    const client = {
      cluster: { health: vi.fn(async () => ({ status: 'yellow' })) },
      indices: {
        getAlias: vi.fn(async () => {
          throw { meta: { statusCode: 404 } };
        }),
        exists: vi.fn(async () => false),
      },
    };
    const indicator = new ElasticsearchHealthIndicator(
      client as unknown as Client,
      healthServiceStub(),
    );

    await expect(indicator.isHealthy('elasticsearch')).resolves.toMatchObject({
      elasticsearch: {
        status: 'down',
        message: `Search alias "${ENTRY_INDEX_ALIAS}" is missing`,
      },
    });
  });

  it('detects a concrete index that conflicts with the alias', async () => {
    const client = {
      cluster: { health: vi.fn(async () => ({ status: 'yellow' })) },
      indices: {
        getAlias: vi.fn(async () => {
          throw { meta: { statusCode: 404 } };
        }),
        exists: vi.fn(async () => true),
      },
    };
    const indicator = new ElasticsearchHealthIndicator(
      client as unknown as Client,
      healthServiceStub(),
    );

    await expect(indicator.isHealthy('elasticsearch')).resolves.toMatchObject({
      elasticsearch: {
        status: 'down',
        message: `Concrete index "${ENTRY_INDEX_ALIAS}" conflicts with the expected alias`,
      },
    });
  });
});
