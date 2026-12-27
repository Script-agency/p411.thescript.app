import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';

import { OptionalAuth, Public } from '../auth/access.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import type { EntryActor } from '../entries/entries.types';
import { AttachmentsService, type AttachmentResponse } from './attachments.service';
import { DEFAULT_MAX_ARCHIVE_SIZE_BYTES } from './file-policy';
import { createTempUploadStorage } from './temp-upload.storage';

function contentDisposition(fileName: string): string {
  const fallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'download';

  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

@Controller()
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @OptionalAuth()
  @Get('entries/:id/attachments')
  list(
    @Param('id', new ParseUUIDPipe()) entryId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ items: AttachmentResponse[] }> {
    const actor = request.auth
      ? {
          id: request.auth.user.id,
          globalRole: request.auth.user.globalRole,
        }
      : null;

    return this.attachments.list(actor, entryId);
  }

  @Post('entries/:id/attachments')
  @HttpCode(201)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: createTempUploadStorage(),
      limits: {
        fileSize: DEFAULT_MAX_ARCHIVE_SIZE_BYTES,
        files: 1,
      },
    }),
  )
  upload(
    @Param('id', new ParseUUIDPipe()) entryId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<AttachmentResponse> {
    return this.attachments.upload(this.requireActor(request), entryId, file, idempotencyKey);
  }

  @OptionalAuth()
  @Get('attachments/:id/link')
  async link(
    @Param('id', new ParseUUIDPipe()) attachmentId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ url: string }> {
    const actor = request.auth
      ? {
          id: request.auth.user.id,
          globalRole: request.auth.user.globalRole,
        }
      : null;
    const url = await this.attachments.createSignedUrl(attachmentId, actor);

    return { url };
  }

  @OptionalAuth()
  @Get('attachments/:id')
  async download(
    @Param('id', new ParseUUIDPipe()) attachmentId: string,
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    const actor = request.auth
      ? {
          id: request.auth.user.id,
          globalRole: request.auth.user.globalRole,
        }
      : null;
    const location = await this.attachments.createSignedUrl(attachmentId, actor);

    response.redirect(302, location);
  }

  @Public()
  @Get('attachments/:id/content')
  async content(
    @Param('id', new ParseUUIDPipe()) attachmentId: string,
    @Query('expires') expires: string | undefined,
    @Query('viewer') viewer: string | undefined,
    @Query('signature') signature: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.attachments.getContent(attachmentId, expires, viewer, signature);

    response.setHeader('Content-Type', 'application/octet-stream');
    response.setHeader('Content-Disposition', contentDisposition(file.fileName));
    response.setHeader('Content-Length', String(file.sizeBytes));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, no-store');
    await pipeline(file.body, response);
  }

  private requireActor(request: AuthenticatedRequest): EntryActor {
    if (!request.auth) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    return {
      id: request.auth.user.id,
      globalRole: request.auth.user.globalRole,
    };
  }
}
