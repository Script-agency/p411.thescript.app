import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';

import { RolesGuard } from './roles.guard';

function contextFor(globalRole: 'user' | 'admin'): ExecutionContext {
  return {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({
      getRequest: () => ({
        auth: {
          user: { globalRole },
        },
      }),
    }),
  } as unknown as ExecutionContext;
}

function guardWith(roles: string[] | undefined): RolesGuard {
  const reflector = {
    getAllAndOverride: vi.fn().mockReturnValue(roles),
  } as unknown as Reflector;

  return new RolesGuard(reflector);
}

describe('RolesGuard', () => {
  it('allows routes without role restrictions', () => {
    expect(guardWith(undefined).canActivate(contextFor('user'))).toBe(true);
  });

  it('allows an administrator for admin-only routes', () => {
    expect(guardWith(['admin']).canActivate(contextFor('admin'))).toBe(true);
  });

  it('rejects a regular user for admin-only routes', () => {
    expect(() => guardWith(['admin']).canActivate(contextFor('user'))).toThrow(
      expect.objectContaining({ status: 403 }),
    );
  });
});
