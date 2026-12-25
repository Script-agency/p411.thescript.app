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
import { Roles } from '../auth/access.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { AdminTagsQueryDto } from './dto/admin-tags-query.dto';
import { MergeTagsDto } from './dto/merge-tags.dto';
import { UpdateTagDto } from './dto/update-tag.dto';
import { TagsService, type AdminTagResponse, type TagResponse } from './tags.service';

@Controller('admin/tags')
@Roles('admin')
export class AdminTagsController {
  constructor(private readonly tags: TagsService) {}

  @Get()
  list(@Query() query: AdminTagsQueryDto): Promise<{ items: AdminTagResponse[] }> {
    return this.tags.listForAdmin(query.q, query.limit);
  }

  @Patch(':id')
  rename(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTagDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<TagResponse> {
    return this.tags.rename(id, dto, this.requireActorId(request), this.getAuditContext(request));
  }

  @Post('merge')
  @HttpCode(200)
  merge(@Body() dto: MergeTagsDto, @Req() request: AuthenticatedRequest): Promise<TagResponse> {
    return this.tags.merge(dto, this.requireActorId(request), this.getAuditContext(request));
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    return this.tags.remove(id, this.requireActorId(request), this.getAuditContext(request));
  }

  private requireActorId(request: AuthenticatedRequest): string {
    if (!request.auth) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    return request.auth.user.id;
  }

  private getAuditContext(request: AuthenticatedRequest): AuditRequestContext {
    return {
      ip: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    };
  }
}
