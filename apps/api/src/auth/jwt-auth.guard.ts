import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { and, eq } from 'drizzle-orm';

import { refreshSessions, users } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import {
  IS_OPTIONAL_AUTH_KEY,
  IS_PUBLIC_KEY,
  OPTIONAL_AUTH_IGNORE_INVALID_KEY,
} from './access.decorators';
import type { AccessTokenPayload, AuthenticatedRequest, Database } from './auth.types';
import { publicUserColumns } from './auth.types';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const isOptional = this.reflector.getAllAndOverride<boolean>(IS_OPTIONAL_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const ignoreInvalidToken =
      isOptional &&
      this.reflector.getAllAndOverride<boolean>(OPTIONAL_AUTH_IGNORE_INVALID_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
    const authorization = request.headers.authorization;

    if (isOptional && !authorization) {
      return true;
    }

    if (!authorization?.startsWith('Bearer ')) {
      if (ignoreInvalidToken) {
        return true;
      }

      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    const token = authorization.slice('Bearer '.length).trim();

    if (!token) {
      if (ignoreInvalidToken) {
        return true;
      }

      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is missing',
      });
    }

    let payload: AccessTokenPayload;

    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      if (ignoreInvalidToken) {
        return true;
      }

      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is invalid or expired',
      });
    }

    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
      if (ignoreInvalidToken) {
        return true;
      }

      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Access token is invalid',
      });
    }

    const [record] = await this.db
      .select({
        session: {
          id: refreshSessions.id,
          expiresAt: refreshSessions.expiresAt,
          revokedAt: refreshSessions.revokedAt,
        },
        user: publicUserColumns,
      })
      .from(refreshSessions)
      .innerJoin(users, eq(users.id, refreshSessions.userId))
      .where(and(eq(refreshSessions.id, payload.sid), eq(refreshSessions.userId, payload.sub)))
      .limit(1);

    if (!record || record.session.revokedAt || record.session.expiresAt <= new Date()) {
      if (ignoreInvalidToken) {
        return true;
      }

      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        detail: 'Session is invalid or revoked',
      });
    }

    if (record.user.status !== 'active') {
      if (ignoreInvalidToken) {
        return true;
      }

      throw new ForbiddenException({
        code: 'ACCOUNT_BLOCKED',
        detail: 'Account is blocked',
      });
    }

    if (!record.user.emailVerifiedAt) {
      if (ignoreInvalidToken) {
        return true;
      }

      throw new ForbiddenException({
        code: 'EMAIL_NOT_VERIFIED',
        detail: 'Email is not verified',
      });
    }

    request.auth = {
      user: record.user,
      sessionId: record.session.id,
    };

    return true;
  }
}
