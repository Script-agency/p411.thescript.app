import { config as loadEnv } from 'dotenv';
import { defineConfig } from 'drizzle-kit';

import { ENV_FILE_PATHS } from './src/config/env-paths';

loadEnv({ path: ENV_FILE_PATHS, quiet: true });

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required for Drizzle Kit commands');
}

export default defineConfig({
  schema: './src/database/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
});
