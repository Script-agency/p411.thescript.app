import { describe, expect, it, vi } from 'vitest';

import { REQUEST_ID_HEADER, resolveRequestId } from './request-id';

describe('resolveRequestId', () => {
  it('preserves a valid incoming request id', () => {
    const setHeader = vi.fn();
    const requestId = resolveRequestId(
      { headers: { [REQUEST_ID_HEADER]: 'client-request-1234' } },
      { setHeader },
    );

    expect(requestId).toBe('client-request-1234');
    expect(setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, 'client-request-1234');
  });

  it('generates a request id when the incoming value is invalid', () => {
    const setHeader = vi.fn();
    const requestId = resolveRequestId({ headers: { [REQUEST_ID_HEADER]: 'bad' } }, { setHeader });

    expect(requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, requestId);
  });

  it('supports an array header', () => {
    const requestId = resolveRequestId({
      headers: { [REQUEST_ID_HEADER]: ['array-request-1234', 'ignored-value'] },
    });

    expect(requestId).toBe('array-request-1234');
  });
});
