import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';

import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { CategoriesModule } from './categories/categories.module';
import { CommentsModule } from './comments/comments.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RolesGuard } from './auth/roles.guard';
import { ProblemDetailsFilter } from './common/errors/problem-details.filter';
import { createLoggerParams } from './common/logging/logger.config';
import { ApiRateLimitGuard } from './common/rate-limit/api-rate-limit.guard';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { appConfigOptions } from './config/config.options';
import type { Env } from './config/env.schema';
import { EntriesModule } from './entries/entries.module';
import { FilesModule } from './files/files.module';
import { HealthModule } from './health/health.module';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { ProfileModule } from './profile/profile.module';
import { QueueModule } from './queue/queue.module';
import { SearchModule } from './search/search.module';
import { SettingsModule } from './settings/settings.module';
import { TagsModule } from './tags/tags.module';

@Module({
  imports: [
    ConfigModule.forRoot(appConfigOptions),
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => createLoggerParams(config),
    }),
    InfrastructureModule,
    RateLimitModule,
    QueueModule,
    AuthModule,
    AdminModule,
    ProfileModule,
    EntriesModule,
    FilesModule,
    CommentsModule,
    CategoriesModule,
    TagsModule,
    SearchModule,
    SettingsModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_FILTER,
      useClass: ProblemDetailsFilter,
    },
    {
      provide: APP_GUARD,
      useClass: ApiRateLimitGuard,
    },
    {
      provide: APP_GUARD,
      useExisting: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_PIPE,
      useFactory: () =>
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
          transformOptions: {
            enableImplicitConversion: true,
          },
          validationError: {
            target: false,
            value: false,
          },
        }),
    },
  ],
})
export class AppModule {}
