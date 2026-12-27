import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { eq } from 'drizzle-orm';

import type { Env } from '../config/env.schema';
import { users } from '../database/schema';
import { DRIZZLE, S3_CLIENT } from '../infrastructure/infrastructure.tokens';
import type { Database, PublicUser } from '../auth/auth.types';
import { publicUserColumns } from '../auth/auth.types';
import type { UpdateProfileDto } from './dto/update-profile.dto';
import { isAvatarSignatureValid, isAvatarUrlForUser } from './profile.avatar-validation';
import { AVATAR_MIME_EXTENSIONS, MAX_AVATAR_SIZE_BYTES, getAvatarKey } from './profile.constants';

@Injectable()
export class ProfileService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async updateProfile(userId: string, dto: UpdateProfileDto): Promise<PublicUser> {
    const values: {
      displayName?: string;
      avatarUrl?: string;
      jobTitle?: string | null;
      stack?: string | null;
      theme?: string;
    } = {};

    if (dto.displayName !== undefined) {
      values.displayName = dto.displayName.trim();
    }

    if (dto.avatarUrl !== undefined) {
      const avatarUrl = dto.avatarUrl.trim();

      if (!isAvatarUrlForUser(avatarUrl, userId)) {
        throw new BadRequestException({
          code: 'AVATAR_URL_NOT_ALLOWED',
          detail: 'avatarUrl must reference the current user uploaded avatar',
        });
      }

      values.avatarUrl = avatarUrl;
    }

    if (dto.jobTitle !== undefined) {
      values.jobTitle = dto.jobTitle === null ? null : dto.jobTitle.trim() || null;
    }

    if (dto.stack !== undefined) {
      values.stack = dto.stack === null ? null : dto.stack.trim() || null;
    }

    if (dto.theme !== undefined) {
      values.theme = dto.theme;
    }

    if (Object.keys(values).length === 0) {
      throw new BadRequestException({
        code: 'EMPTY_PROFILE_UPDATE',
        detail: 'At least one profile field is required',
      });
    }

    const [updated] = await this.db
      .update(users)
      .set({
        ...values,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning(publicUserColumns);

    if (!updated) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        detail: 'User not found',
      });
    }

    return updated;
  }

  async uploadAvatar(userId: string, file?: Express.Multer.File): Promise<PublicUser> {
    if (!file) {
      throw new BadRequestException({
        code: 'AVATAR_REQUIRED',
        detail: 'Avatar file is required',
      });
    }

    if (!AVATAR_MIME_EXTENSIONS[file.mimetype]) {
      throw new BadRequestException({
        code: 'AVATAR_INVALID_TYPE',
        detail: 'Avatar must be a JPEG, PNG or WebP image',
      });
    }

    if (file.size > MAX_AVATAR_SIZE_BYTES) {
      throw new HttpException(
        {
          code: 'AVATAR_TOO_LARGE',
          detail: 'Avatar must be at most 2 MB',
        },
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }

    if (!file.buffer || !isAvatarSignatureValid(file.buffer, file.mimetype)) {
      throw new BadRequestException({
        code: 'AVATAR_INVALID_SIGNATURE',
        detail: 'Avatar content does not match its declared image type',
      });
    }

    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.config.get('S3_BUCKET', { infer: true }),
        Key: getAvatarKey(userId),
        Body: file.buffer,
        ContentType: file.mimetype,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );

    const avatarUrl = `/api/v1/avatars/${userId}?v=${Date.now()}`;
    const [updated] = await this.db
      .update(users)
      .set({
        avatarUrl,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning(publicUserColumns);

    if (!updated) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        detail: 'User not found',
      });
    }

    return updated;
  }
}
