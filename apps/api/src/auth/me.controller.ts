import { Controller, Get, Req, UnauthorizedException, UseGuards } from '@nestjs/common';

import type { AuthenticatedRequest, PublicUser } from './auth.types';
import { JwtAuthGuard } from './jwt-auth.guard';

@Controller('me')
export class MeController {
  @Get()
  @UseGuards(JwtAuthGuard)
  getMe(@Req() request: AuthenticatedRequest): PublicUser {
    if (!request.auth) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    return request.auth.user;
  }
}
