import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, isNull, ne, or, sql, type SQL } from 'drizzle-orm';

import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { publicUserColumns, type Database } from '../auth/auth.types';
import { containsLikePattern } from '../common/database/like-pattern';
import { refreshSessions, users } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import type { AdminUserListResponse, AdminUserResponse } from './admin-users.types';
import type { ListAdminUsersQueryDto } from './dto/list-admin-users.query';
import type { UpdateAdminUserDto } from './dto/update-admin-user.dto';

export interface AdminActionContext {
  ip?: string | null;
  userAgent?: string | null;
}

type AdminUserSortField = 'createdAt' | 'updatedAt' | 'lastLoginAt' | 'email';

function userNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'USER_NOT_FOUND',
    detail: 'User not found',
  });
}

function lastAdminProtected(): ConflictException {
  return new ConflictException({
    code: 'LAST_ADMIN_PROTECTED',
    detail: 'Cannot remove the last active administrator',
  });
}

function cannotBlockSelf(): ConflictException {
  return new ConflictException({
    code: 'CANNOT_BLOCK_SELF',
    detail: 'An administrator cannot block their own account',
  });
}

@Injectable()
export class AdminUsersService {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListAdminUsersQueryDto): Promise<AdminUserListResponse> {
    const conditions: SQL[] = [];
    const search = query.q?.trim();

    if (search) {
      const pattern = containsLikePattern(search);
      const searchCondition = or(ilike(users.email, pattern), ilike(users.displayName, pattern));

      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }

    if (query.role) {
      conditions.push(eq(users.globalRole, query.role));
    }

    if (query.status) {
      conditions.push(eq(users.status, query.status));
    }

    const [sortField, sortDirection] = query.sort.split(':') as [
      AdminUserSortField,
      'asc' | 'desc',
    ];
    const sortColumn =
      sortField === 'updatedAt'
        ? users.updatedAt
        : sortField === 'lastLoginAt'
          ? users.lastLoginAt
          : sortField === 'email'
            ? users.email
            : users.createdAt;
    const orderBy = sortDirection === 'asc' ? asc(sortColumn) : desc(sortColumn);
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const totalRows = await this.db.select({ total: count() }).from(users).where(where);
    const total = totalRows[0]?.total ?? 0;
    const rows = await this.db
      .select(publicUserColumns)
      .from(users)
      .where(where)
      .orderBy(orderBy, desc(users.id))
      .limit(query.pageSize)
      .offset(offset);

    return {
      items: rows,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
      },
    };
  }

  async update(
    actorId: string,
    userId: string,
    dto: UpdateAdminUserDto,
    context: AdminActionContext,
  ): Promise<AdminUserResponse> {
    const hasStatusChange = dto.status !== undefined;
    const hasRoleChange = dto.globalRole !== undefined;
    const hasRevokeSessions = dto.revokeSessions === true;
    const hasPasswordReset = dto.initiatePasswordReset === true;

    if (!hasStatusChange && !hasRoleChange && !hasRevokeSessions && !hasPasswordReset) {
      throw new BadRequestException({
        code: 'EMPTY_ADMIN_USER_UPDATE',
        detail: 'At least one user action is required',
      });
    }

    if (dto.status === 'blocked' && actorId === userId) {
      throw cannotBlockSelf();
    }

    const result = await this.db.transaction(async (transaction) => {
      await transaction.execute(
        sql`select pg_advisory_xact_lock(hashtext('authority:admin-users')::bigint)`,
      );

      const [target] = await transaction
        .select(publicUserColumns)
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
        .for('update');

      if (!target) {
        throw userNotFound();
      }

      const nextStatus = dto.status ?? target.status;
      const nextRole = dto.globalRole ?? target.globalRole;
      const losesActiveAdmin =
        target.globalRole === 'admin' &&
        target.status === 'active' &&
        (nextRole !== 'admin' || nextStatus !== 'active');

      if (losesActiveAdmin) {
        const otherAdmins = await transaction
          .select({ total: count() })
          .from(users)
          .where(
            and(eq(users.globalRole, 'admin'), eq(users.status, 'active'), ne(users.id, target.id)),
          );

        if ((otherAdmins[0]?.total ?? 0) === 0) {
          throw lastAdminProtected();
        }
      }

      const now = new Date();
      const changes: {
        status?: AdminUserResponse['status'];
        globalRole?: AdminUserResponse['globalRole'];
      } = {};

      if (nextStatus !== target.status) {
        changes.status = nextStatus;
      }

      if (nextRole !== target.globalRole) {
        changes.globalRole = nextRole;
      }

      let updated: AdminUserResponse = target;

      if (Object.keys(changes).length > 0) {
        const [row] = await transaction
          .update(users)
          .set({ ...changes, updatedAt: now })
          .where(eq(users.id, target.id))
          .returning(publicUserColumns);

        if (!row) {
          throw userNotFound();
        }

        updated = row;
      }

      const statusChangedToBlocked = nextStatus === 'blocked' && target.status !== 'blocked';
      const shouldRevokeSessions = statusChangedToBlocked || hasRevokeSessions;
      let revokedSessions = 0;

      if (shouldRevokeSessions) {
        const revoked = await transaction
          .update(refreshSessions)
          .set({ revokedAt: now })
          .where(and(eq(refreshSessions.userId, target.id), isNull(refreshSessions.revokedAt)))
          .returning({ id: refreshSessions.id });

        revokedSessions = revoked.length;
      }

      if (nextStatus !== target.status) {
        if (nextStatus === 'blocked') {
          await this.audit.record(
            {
              actorId,
              action: AUDIT_ACTIONS.USER_BLOCKED,
              targetType: 'user',
              targetId: target.id,
              metadata: {
                previousStatus: target.status,
                status: nextStatus,
                revokedSessions,
              },
              ip: context.ip,
              userAgent: context.userAgent,
            },
            transaction,
          );
        } else {
          await this.audit.record(
            {
              actorId,
              action: AUDIT_ACTIONS.USER_UNBLOCKED,
              targetType: 'user',
              targetId: target.id,
              metadata: {
                previousStatus: target.status,
                status: nextStatus,
              },
              ip: context.ip,
              userAgent: context.userAgent,
            },
            transaction,
          );
        }
      }

      if (nextRole !== target.globalRole) {
        await this.audit.record(
          {
            actorId,
            action: AUDIT_ACTIONS.USER_ROLE_CHANGED,
            targetType: 'user',
            targetId: target.id,
            metadata: {
              previousRole: target.globalRole,
              globalRole: nextRole,
            },
            ip: context.ip,
            userAgent: context.userAgent,
          },
          transaction,
        );
      }

      if (hasRevokeSessions && !statusChangedToBlocked && revokedSessions > 0) {
        await this.audit.record(
          {
            actorId,
            action: AUDIT_ACTIONS.USER_SESSIONS_REVOKED,
            targetType: 'user',
            targetId: target.id,
            metadata: { revokedSessions },
            ip: context.ip,
            userAgent: context.userAgent,
          },
          transaction,
        );
      }

      if (hasPasswordReset) {
        await this.audit.record(
          {
            actorId,
            action: AUDIT_ACTIONS.USER_PASSWORD_RESET_REQUESTED,
            targetType: 'user',
            targetId: target.id,
            metadata: {},
            ip: context.ip,
            userAgent: context.userAgent,
          },
          transaction,
        );
      }

      return {
        user: updated,
        passwordResetUserId: hasPasswordReset ? target.id : null,
      };
    });

    if (result.passwordResetUserId) {
      await this.auth.initiatePasswordResetForUser(result.passwordResetUserId);
    }

    return result.user;
  }
}
