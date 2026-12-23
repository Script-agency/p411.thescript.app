import { resolve } from 'node:path';

/**
 * Supports both `pnpm --filter @authority/api dev` (cwd: apps/api)
 * and direct launch from the repository root.
 */
export const ENV_FILE_PATHS = [
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), '../../.env'),
  resolve(__dirname, '../../../..', '.env'),
];
