import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';

import type { AuditRequestContext } from '../audit/audit.service';
import { Roles } from '../auth/access.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { CategoriesService, type CategoryResponse } from './categories.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

@Controller('admin/categories')
@Roles('admin')
export class AdminCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Post()
  create(
    @Body() dto: CreateCategoryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<CategoryResponse> {
    return this.categories.create(this.requireActorId(request), dto, this.getAuditContext(request));
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCategoryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<CategoryResponse> {
    return this.categories.update(
      id,
      dto,
      this.requireActorId(request),
      this.getAuditContext(request),
    );
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<void> {
    return this.categories.remove(id, this.requireActorId(request), this.getAuditContext(request));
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
