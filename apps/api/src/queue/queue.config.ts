import type { BullRootModuleOptions } from '@nestjs/bullmq';
import type { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.schema';

export function createBullRootOptions(config: ConfigService<Env, true>): BullRootModuleOptions {
  return {
    connection: {
      url: config.get('REDIS_URL', { infer: true }),
      maxRetriesPerRequest: null,
    },
  };
}
