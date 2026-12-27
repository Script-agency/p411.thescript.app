import type { Client } from '@elastic/elasticsearch';
import { describe, expect, it, vi } from 'vitest';

import { ENTRY_INDEX_ALIAS, ENTRY_INDEX_NAME } from './entry-index.definition';
import { SearchIndexService } from './search-index.service';

function createClient(
  options: { indexExists?: boolean; aliasExists?: boolean; concreteConflict?: boolean } = {},
) {
  const indexExists = options.indexExists ?? false;
  const aliasExists = options.aliasExists ?? false;
  const concreteConflict = options.concreteConflict ?? false;
  const client = {
    indices: {
      putIndexTemplate: vi.fn(async () => ({})),
      existsAlias: vi.fn(async () => aliasExists),
      exists: vi.fn(async ({ index }: { index: string }) => {
        if (index === ENTRY_INDEX_NAME) {
          return indexExists;
        }

        if (index === ENTRY_INDEX_ALIAS) {
          return concreteConflict;
        }

        return false;
      }),
      create: vi.fn(async () => ({})),
      putAlias: vi.fn(async () => ({})),
    },
  };

  return client;
}

describe('SearchIndexService', () => {
  it('creates the template, index and alias in a clean environment', async () => {
    const client = createClient();
    const service = new SearchIndexService(client as unknown as Client);

    await expect(service.ensureIndex()).resolves.toEqual({
      indexName: ENTRY_INDEX_NAME,
      alias: ENTRY_INDEX_ALIAS,
      created: true,
    });
    expect(client.indices.putIndexTemplate).toHaveBeenCalledTimes(1);
    expect(client.indices.create).toHaveBeenCalledWith(
      expect.objectContaining({ index: ENTRY_INDEX_NAME }),
    );
    expect(client.indices.putAlias).toHaveBeenCalledWith({
      index: ENTRY_INDEX_NAME,
      name: ENTRY_INDEX_ALIAS,
    });
  });

  it('is idempotent when the index and alias already exist', async () => {
    const client = createClient({ indexExists: true, aliasExists: true });
    const service = new SearchIndexService(client as unknown as Client);

    await expect(service.ensureIndex()).resolves.toEqual({
      indexName: ENTRY_INDEX_NAME,
      alias: ENTRY_INDEX_ALIAS,
      created: false,
    });
    expect(client.indices.create).not.toHaveBeenCalled();
    expect(client.indices.putAlias).not.toHaveBeenCalled();
  });

  it('handles concurrent creation by another API or worker process', async () => {
    const client = createClient();
    client.indices.create.mockRejectedValueOnce({
      meta: { statusCode: 400 },
      body: { error: { type: 'resource_already_exists_exception' } },
    });
    const service = new SearchIndexService(client as unknown as Client);

    await expect(service.ensureIndex()).resolves.toMatchObject({ created: false });
    expect(client.indices.putAlias).toHaveBeenCalledTimes(1);
  });

  it('fails fast when a concrete index occupies the alias name', async () => {
    const client = createClient({ concreteConflict: true });
    const service = new SearchIndexService(client as unknown as Client);

    await expect(service.ensureIndex()).rejects.toThrow(
      /Concrete Elasticsearch index "entries" conflicts/,
    );
    expect(client.indices.create).not.toHaveBeenCalled();
    expect(client.indices.putAlias).not.toHaveBeenCalled();
  });

  it('runs ensureIndex during application bootstrap', async () => {
    const client = createClient();
    const service = new SearchIndexService(client as unknown as Client);
    const ensureSpy = vi.spyOn(service, 'ensureIndex');

    await service.onApplicationBootstrap();

    expect(ensureSpy).toHaveBeenCalledTimes(1);
  });
});
