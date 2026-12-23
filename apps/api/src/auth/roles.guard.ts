import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { AuthenticatedRequest } from './auth.types';
import { ROLES_KEY, type RequiredRole } from './access.decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<RequiredRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!roles || roles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.auth?.user;

    if (!user) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        detail: 'Insufficient permissions',
      });
    }

    if (!roles.includes(user.globalRole)) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        detail: 'Insufficient permissions',
      });
    }

    return true;
  }
}
