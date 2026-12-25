import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';

import type { AuditRequestContext } from '../audit/audit.service';
import { OptionalAuth } from '../auth/access.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import type { EntryActor } from '../entries/entries.types';
import {
  CommentsService,
  type CommentListResponse,
  type CommentResponse,
} from './comments.service';
import { CreateCommentDto } from './dto/create-comment.dto';
import { ListCommentsQueryDto } from './dto/list-comments.query';

@Controller()
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @OptionalAuth()
  @Get('entries/:id/comments')
  list(
    @Param('id', new ParseUUIDPipe()) entryId: string,
    @Query() query: ListCommentsQueryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<CommentListResponse> {
    const actor = request.auth
      ? {
          id: request.auth.user.id,
          globalRole: request.auth.user.globalRole,
        }
      : null;

    return this.comments.list(entryId, actor, query);
  }

  @Post('entries/:id/comments')
  create(
    @Param('id', new ParseUUIDPipe()) entryId: string,
    @Body() dto: CreateCommentDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<CommentResponse> {
    return this.comments.create(this.requireActor(request), entryId, dto);
  }

  @Patch('comments/:id')
  update(
    @Param('id', new ParseUUIDPipe()) commentId: string,
    @Body() dto: CreateCommentDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<CommentResponse> {
    return this.comments.update(this.requireActor(request), commentId, dto);
  }

  @Delete('comments/:id')
  @HttpCode(204)
  remove(
    @Param('id', new ParseUUIDPipe()) commentId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    return this.comments.remove(
      this.requireActor(request),
      commentId,
      this.getAuditContext(request),
    );
  }

  private getAuditContext(request: AuthenticatedRequest): AuditRequestContext {
    return {
      ip: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    };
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
