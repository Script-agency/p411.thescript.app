import 'reflect-metadata';

import { Client } from '@elastic/elasticsearch';
import { config as loadEnv } from 'dotenv';

import { ENV_FILE_PATHS } from '../config/env-paths';
import { SearchIndexService } from './search-index.service';

loadEnv({ path: ENV_FILE_PATHS, quiet: true });

async function main(): Promise<void> {
  const client = new Client({
    node: process.env.ELASTICSEARCH_URL ?? 'http://localhost:9200',
    maxRetries: 0,
    requestTimeout: 10_000,
  });

  try {
    const result = await new SearchIndexService(client).ensureIndex();
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    await client.close();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});
