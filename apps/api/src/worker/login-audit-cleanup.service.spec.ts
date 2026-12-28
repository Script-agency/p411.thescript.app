import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';

import type { Database } from '../auth/auth.types';
import { LOGIN_AUDIT_RETENTION_MS, LoginAuditCleanupService } from './login-audit-cleanup.service';

describe('LoginAuditCleanupService', () => {
  it('deletes login audit events older than the retention window', async () => {
    const returning = vi.fn(async () => [{ id: 'audit-1' }]);
    const where = vi.fn(() => ({ returning }));
    const db = { delete: vi.fn(() => ({ where })) } as unknown as Database;
    const logger = { info: vi.fn(), warn: vi.fn() };
    const service = new LoginAuditCleanupService(db, logger as unknown as PinoLogger);

    const now = 2_000_000_000_000;
    const removed = await service.cleanupExpired(now);

    expect(removed).toBe(1);
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(where).toHaveBeenCalledTimes(1);
    expect(now - LOGIN_AUDIT_RETENTION_MS).toBeGreaterThan(0);
  });
});
