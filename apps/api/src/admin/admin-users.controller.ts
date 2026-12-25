import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';

import { Roles } from '../auth/access.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { AdminUsersService } from './admin-users.service';
import type { AdminUserListResponse, AdminUserResponse } from './admin-users.types';
import { ListAdminUsersQueryDto } from './dto/list-admin-users.query';
import { UpdateAdminUserDto } from './dto/update-admin-user.dto';

@Controller('admin/users')
@Roles('admin')
export class AdminUsersController {
  constructor(private readonly adminUsers: AdminUsersService) {}

  @Get()
  list(@Query() query: ListAdminUsersQueryDto): Promise<AdminUserListResponse> {
    return this.adminUsers.list(query);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAdminUserDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<AdminUserResponse> {
    const auth = request.auth;

    if (!auth) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    return this.adminUsers.update(auth.user.id, id, dto, {
      ip: request.ip ?? null,
      userAgent: request.get('user-agent') ?? null,
    });
  }
}
