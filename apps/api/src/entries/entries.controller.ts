import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Response } from 'express';
import type { AuditRequestContext } from '../audit/audit.service';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { OptionalAuth, Public, Roles } from '../auth/access.decorators';
import { CreateEntryDto } from './dto/create-entry.dto';
import { ListEntriesQueryDto } from './dto/list-entries.query';
import { UpdateEntryDto } from './dto/update-entry.dto';
import { EntriesService, type EntryListResponse, type EntryResponse } from './entries.service';
import type { EntryActor } from './entries.types';

@Controller('entries')
export class EntriesController {
  constructor(private readonly entries: EntriesService) {}

  @Public()
  @Get()
  list(@Query() query: ListEntriesQueryDto): Promise<EntryListResponse> {
    return this.entries.list(query);
  }

  @OptionalAuth()
  @Get(':id')
  getById(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<EntryResponse> {
    return this.entries.getById(id, this.getOptionalActor(request), this.getViewerKey(request));
  }

  @OptionalAuth()
  @Get(':id/export/markdown')
  async exportMarkdown(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
    @Res() response: Response,
  ): Promise<void> {
    const exported = await this.entries.exportMarkdown(this.getOptionalActor(request), id);

    response.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    response.setHeader('Content-Disposition', exported.contentDisposition);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, no-store');
    response.send(exported.markdown);
  }

  @Post()
  create(
    @Body() dto: CreateEntryDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Req() request: AuthenticatedRequest,
  ): Promise<EntryResponse> {
    return this.entries.create(this.requireActor(request), dto, idempotencyKey);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateEntryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<EntryResponse> {
    return this.entries.update(this.requireActor(request), id, dto, this.getAuditContext(request));
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    return this.entries.remove(this.requireActor(request), id, this.getAuditContext(request));
  }

  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<EntryResponse> {
    return this.entries.publish(this.requireActor(request), id, this.getAuditContext(request));
  }

  @Post(':id/unpublish')
  @HttpCode(200)
  unpublish(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<EntryResponse> {
    return this.entries.unpublish(this.requireActor(request), id, this.getAuditContext(request));
  }

  @Roles('admin')
  @Post(':id/hide')
  @HttpCode(200)
  hide(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<EntryResponse> {
    return this.entries.hide(this.requireActor(request), id, this.getAuditContext(request));
  }

  @Roles('admin')
  @Post(':id/unhide')
  @HttpCode(200)
  unhide(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<EntryResponse> {
    return this.entries.unhide(this.requireActor(request), id, this.getAuditContext(request));
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<EntryResponse> {
    return this.entries.restore(this.requireActor(request), id, this.getAuditContext(request));
  }

  private getOptionalActor(request: AuthenticatedRequest): EntryActor | null {
    return request.auth
      ? {
          id: request.auth.user.id,
          globalRole: request.auth.user.globalRole,
        }
      : null;
  }

  private getAuditContext(request: AuthenticatedRequest): AuditRequestContext {
    return {
      ip: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    };
  }

  private getViewerKey(request: AuthenticatedRequest): string {
    if (request.auth) {
      return `user:${request.auth.user.id}`;
    }

    const userAgent = request.headers['user-agent'] ?? '';
    const fingerprint = createHash('sha256')
      .update(`${request.ip ?? 'unknown'}|${userAgent}`)
      .digest('hex');

    return `guest:${fingerprint}`;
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
