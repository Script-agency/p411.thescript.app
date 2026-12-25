import type { Client } from '@elastic/elasticsearch';
import type Redis from 'ioredis';
import { describe, expect, it, vi } from 'vitest';

import type { Database } from '../auth/auth.types';
import { SearchSuggestionService } from './search-suggestion.service';
import { SEARCH_SUGGEST_CACHE_PREFIX, SEARCH_SUGGEST_VERSION_KEY } from './search.service';

const cachedSuggestions = {
  items: [
    {
      type: 'tag' as const,
      value: 'react',
      label: 'React',
      target: '/entries?tags=react',
    },
  ],
};

function createService(get: (key: string) => Promise<string | null>): {
  service: SearchSuggestionService;
  set: ReturnType<typeof vi.fn>;
} {
  const set = vi.fn(async () => 'OK');
  const redis = {
    get,
    set,
    zrevrange: vi.fn(async () => [] as string[]),
  };
  const service = new SearchSuggestionService(
    {} as unknown as Database,
    {} as unknown as Client,
    redis as unknown as Redis,
  );

  return { service, set };
}

describe('SearchSuggestionService cache versioning', () => {
  it('includes the version from Redis in the cache key and uses the test namespace', async () => {
    const keys: string[] = [];
    const get = vi.fn(async (key: string) => {
      keys.push(key);

      if (key === SEARCH_SUGGEST_VERSION_KEY) {
        return '7';
      }

      if (key === `${SEARCH_SUGGEST_CACHE_PREFIX}v7:5:react`) {
        return JSON.stringify(cachedSuggestions);
      }

      return null;
    });
    const { service, set } = createService(get);

    const result = await service.getSuggestions({ q: ' React ', limit: 5 });

    expect(result).toEqual(cachedSuggestions);
    expect(keys).toEqual([SEARCH_SUGGEST_VERSION_KEY, `${SEARCH_SUGGEST_CACHE_PREFIX}v7:5:react`]);
    expect(set).not.toHaveBeenCalled();
    expect(SEARCH_SUGGEST_CACHE_PREFIX).toBe('authority-test:search:suggest:');
    expect(SEARCH_SUGGEST_VERSION_KEY).toBe('authority-test:search:suggest-version');
  });

  it('falls back to version 0 when Redis is unavailable for the version key', async () => {
    const get = vi.fn(async (key: string) => {
      if (key === SEARCH_SUGGEST_VERSION_KEY) {
        throw new Error('redis down');
      }

      if (key === `${SEARCH_SUGGEST_CACHE_PREFIX}v0:5:react`) {
        return JSON.stringify(cachedSuggestions);
      }

      return null;
    });
    const { service } = createService(get);

    const result = await service.getSuggestions({ q: 'react', limit: 5 });

    expect(result).toEqual(cachedSuggestions);
  });
});
