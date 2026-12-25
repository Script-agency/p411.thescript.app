import { Inject, Injectable } from '@nestjs/common';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgTransaction } from 'drizzle-orm/pg-core';

import type { Database } from '../auth/auth.types';
import { auditLogs, type DatabaseSchema } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';

export type AuditTransaction = PgTransaction<
  NodePgQueryResultHKT,
  DatabaseSchema,
  ExtractTablesWithRelations<DatabaseSchema>
>;

export interface AuditEventInput {
  actorId: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuditRequestContext {
  ip?: string | null;
  userAgent?: string | null;
}

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|token|secret|authorization|cookie|api[-_]?key|credential)/i;

function sanitizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item));
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === 'object' && value !== null) {
    const result: Record<string, unknown> = {};

    for (const [key, item] of Object.entries(value)) {
      result[key] = SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : sanitizeValue(item);
    }

    return result;
  }

  return value;
}

export function sanitizeAuditMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  const sanitized = sanitizeValue(metadata);

  if (typeof sanitized === 'object' && sanitized !== null && !Array.isArray(sanitized)) {
    return sanitized as Record<string, unknown>;
  }

  return {};
}

@Injectable()
export class AuditService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async record(event: AuditEventInput, transaction?: AuditTransaction): Promise<void> {
    const values = {
      actorId: event.actorId,
      action: event.action,
      targetType: event.targetType ?? null,
      targetId: event.targetId ?? null,
      metadata: sanitizeAuditMetadata(event.metadata ?? {}),
      ip: event.ip ?? null,
      userAgent: event.userAgent ?? null,
    };

    if (transaction) {
      await transaction.insert(auditLogs).values(values);
      return;
    }

    await this.db.insert(auditLogs).values(values);
  }
}
