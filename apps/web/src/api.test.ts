import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  apiRequest,
  clearAccessToken,
  refreshSession,
  subscribeToSessionExpired,
  type AuthResponse,
  type AuthUser,
} from './api';

const user: AuthUser = {
  id: 'user-1',
  email: 'user@example.com',
  displayName: 'User',
  avatarUrl: null,
  jobTitle: null,
  stack: null,
  theme: 'system',
  globalRole: 'user',
  status: 'active',
  emailVerifiedAt: '2026-12-25T00:00:00.000Z',
  lastLoginAt: null,
  createdAt: '2026-12-25T00:00:00.000Z',
  updatedAt: '2026-12-25T00:00:00.000Z',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function unauthorizedResponse(): Response {
  return jsonResponse({ code: 'UNAUTHORIZED', detail: 'Access token is missing' }, 401);
}

afterEach(() => {
  clearAccessToken();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('refreshSession', () => {
  it('deduplicates concurrent refresh requests', async () => {
    const fetchMock = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return jsonResponse({ accessToken: 'fresh-token', user });
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });

    const [first, second] = await Promise.all([refreshSession(), refreshSession()]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first?.accessToken).toBe('fresh-token');
    expect(second?.accessToken).toBe('fresh-token');
  });
});

describe('apiRequest', () => {
  it('refreshes and retries when the access token is missing', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(unauthorizedResponse())
      .mockResolvedValueOnce(
        jsonResponse({ accessToken: 'fresh-token', user } satisfies AuthResponse),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });

    await expect(apiRequest<{ ok: boolean }>('/entries')).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const retryHeaders = fetchMock.mock.calls[2]?.[1]?.headers as Headers;
    expect(retryHeaders.get('Authorization')).toBe('Bearer fresh-token');
  });

  it('notifies listeners when the session cannot be refreshed', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(unauthorizedResponse())
      .mockResolvedValueOnce(unauthorizedResponse());
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });
    const listener = vi.fn();
    const unsubscribe = subscribeToSessionExpired(listener);

    try {
      await expect(apiRequest('/entries')).rejects.toThrow();
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
  });
});
