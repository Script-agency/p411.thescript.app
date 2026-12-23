import type { ConfigModuleOptions } from '@nestjs/config';

import { ENV_FILE_PATHS } from './env-paths';
import { validateEnv } from './env.schema';

export const appConfigOptions: ConfigModuleOptions = {
  isGlobal: true,
  cache: true,
  envFilePath: ENV_FILE_PATHS,
  validate: validateEnv,
};
