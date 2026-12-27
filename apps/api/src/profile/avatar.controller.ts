import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
} from '@nestjs/common';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';

import { Public } from '../auth/access.decorators';
import type { Env } from '../config/env.schema';
import { S3_CLIENT } from '../infrastructure/infrastructure.tokens';
import { getAvatarKey } from './profile.constants';

function isS3NotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const name = 'name' in error ? (error as { name?: unknown }).name : undefined;
  const metadata =
    '$metadata' in error
      ? (error as { $metadata?: { httpStatusCode?: number } }).$metadata
      : undefined;

  return name === 'NoSuchKey' || metadata?.httpStatusCode === 404;
}

@Controller('avatars')
@Public()
export class AvatarController {
  constructor(
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get(':userId')
  async getAvatar(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Query('v') version: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    try {
      const result = await this.s3.send(
        new GetObjectCommand({
          Bucket: this.config.get('S3_BUCKET', { infer: true }),
          Key: getAvatarKey(userId),
        }),
      );

      if (!result.Body) {
        throw new Error('Avatar body is empty');
      }

      response.setHeader('Content-Type', result.ContentType ?? 'application/octet-stream');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader(
        'Cache-Control',
        version ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      );
      await pipeline(result.Body as Readable, response);
    } catch (error) {
      if (isS3NotFound(error)) {
        throw new NotFoundException({
          code: 'AVATAR_NOT_FOUND',
          detail: 'Avatar not found',
        });
      }

      throw error;
    }
  }
}
