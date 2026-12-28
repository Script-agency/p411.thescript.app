import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, gte, ilike, lte, or, type SQL } from 'drizzle-orm';

import type { Database } from '../auth/auth.types';
import { containsLikePattern } from '../common/database/like-pattern';
import { auditLogs, users } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import type { ListAuditQueryDto } from './dto/list-audit.query';

export interface AuditActorResponse {
  id: string;
  email: string;
  displayName: string;
}

export interface AuditEventResponse {
  id: string;
  actorId: string | null;
  actor: AuditActorResponse | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface AuditListResponse {
  items: AuditEventResponse[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

function parseDateBoundary(value: string, endOfDay: boolean): Date {
  const date = new Date(value);

  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setUTCHours(23, 59, 59, 999);
  }

  return date;
}

@Injectable()
export class AdminAuditService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async list(query: ListAuditQueryDto): Promise<AuditListResponse> {
    const conditions: SQL[] = [];
    const actorSearch = query.actor?.trim();
    const action = query.action?.trim();
    const targetType = query.targetType?.trim();
    const targetId = query.targetId?.trim();

    if (query.actorId) {
      conditions.push(eq(auditLogs.actorId, query.actorId));
    }

    if (actorSearch) {
      const pattern = containsLikePattern(actorSearch);
      const actorCondition = or(ilike(users.email, pattern), ilike(users.displayName, pattern));

      if (actorCondition) {
        conditions.push(actorCondition);
      }
    }

    if (action) {
      conditions.push(eq(auditLogs.action, action));
    }

    if (targetType) {
      conditions.push(eq(auditLogs.targetType, targetType));
    }

    if (targetId) {
      conditions.push(eq(auditLogs.targetId, targetId));
    }

    if (query.dateFrom) {
      conditions.push(gte(auditLogs.createdAt, parseDateBoundary(query.dateFrom, false)));
    }

    if (query.dateTo) {
      conditions.push(lte(auditLogs.createdAt, parseDateBoundary(query.dateTo, true)));
    }

    if (query.dateFrom && query.dateTo) {
      const dateFrom = parseDateBoundary(query.dateFrom, false);
      const dateTo = parseDateBoundary(query.dateTo, true);

      if (dateFrom > dateTo) {
        throw new BadRequestException({
          code: 'INVALID_DATE_RANGE',
          detail: 'dateFrom must be earlier than or equal to dateTo',
        });
      }
    }

    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const totalRows = await this.db
      .select({ total: count() })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(where);
    const total = totalRows[0]?.total ?? 0;

    const rows = await this.db
      .select({
        id: auditLogs.id,
        actorId: auditLogs.actorId,
        actorEmail: users.email,
        actorDisplayName: users.displayName,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        metadata: auditLogs.metadata,
        ip: auditLogs.ip,
        userAgent: auditLogs.userAgent,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(query.pageSize)
      .offset(offset);

    return {
      items: rows.map((row) => ({
        id: row.id,
        actorId: row.actorId,
        actor:
          row.actorId && row.actorEmail
            ? {
                id: row.actorId,
                email: row.actorEmail,
                displayName: row.actorDisplayName ?? 'Удалённый пользователь',
              }
            : null,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        metadata: row.metadata ?? {},
        ip: row.ip,
        userAgent: row.userAgent,
        createdAt: row.createdAt,
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
      },
    };
  }
}
