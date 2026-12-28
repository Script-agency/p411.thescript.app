import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  apiBaseUrl,
  apiRequest,
  clearAccessToken,
  createCategory,
  deleteCategory,
  deleteTag,
  downloadEntryMarkdown,
  fetchAdminTags,
  hideEntry,
  login,
  logout,
  mergeTags,
  refreshSession,
  renameTag,
  subscribeToSessionExpired,
  unhideEntry,
  uploadAttachment,
  unpublishEntry,
  updateCategory,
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

function markdownResponse(body: string, contentDisposition?: string): Response {
  const headers: Record<string, string> = {
    'content-type': 'text/markdown; charset=utf-8',
  };

  if (contentDisposition !== undefined) {
    headers['content-disposition'] = contentDisposition;
  }

  return new Response(body, { status: 200, headers });
}

const exportEntryId = '123e4567-e89b-12d3-a456-426614174000';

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

  it('retries refresh with a freshly issued CSRF cookie after a browser restart', async () => {
    let cookie = '';
    let attempts = 0;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      attempts += 1;
      const headers = new Headers(init?.headers);

      if (attempts === 1) {
        expect(headers.get('X-CSRF-Token')).toBeNull();
        cookie = 'csrf_token=restored-csrf';
        return jsonResponse({ code: 'CSRF_TOKEN_INVALID', detail: 'CSRF token is missing' }, 403);
      }

      expect(headers.get('X-CSRF-Token')).toBe('restored-csrf');
      return jsonResponse({ accessToken: 'restored-token', user } satisfies AuthResponse);
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', {
      get cookie() {
        return cookie;
      },
    });

    const result = await refreshSession();

    expect(result?.accessToken).toBe('restored-token');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry refresh after an invalid refresh token', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ code: 'INVALID_REFRESH_TOKEN', detail: 'Invalid refresh token' }, 401),
    );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: 'csrf_token=csrf' });

    await expect(refreshSession()).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('coordinates refresh across tabs and broadcasts the new access token', async () => {
    const postMessage = vi.fn();
    const storage = new Map();

    class FakeBroadcastChannel {
      addEventListener() {
        // Listener registration is enough for the single-tab test.
      }

      postMessage(message: unknown) {
        postMessage(message);
      }
    }

    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string): string | null => storage.get(key) ?? null,
        setItem: (key: string, value: string): void => {
          storage.set(key, String(value));
        },
      },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
    vi.stubGlobal('navigator', {
      locks: {
        request: async (_name: string, callback: () => Promise<unknown>) => callback(),
      },
    });
    vi.stubGlobal('document', { cookie: '' });

    const fetchMock = vi.fn(async () =>
      jsonResponse({ accessToken: 'tab-fresh-token', user } satisfies AuthResponse),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await refreshSession();

    expect(result?.accessToken).toBe('tab-fresh-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'refreshed',
        accessToken: 'tab-fresh-token',
        user,
      }),
    );
  });
});

describe('resolveApiUrl', () => {
  it('resolves relative avatar paths against the API base URL', async () => {
    const { resolveApiUrl } = await import('./api');
    expect(resolveApiUrl('/api/v1/avatars/user-1')).toBe(
      `${new URL(apiBaseUrl).origin}/api/v1/avatars/user-1`,
    );
    expect(resolveApiUrl('https://cdn.example/avatar.png')).toBe('https://cdn.example/avatar.png');
  });
});

describe('logout', () => {
  it('calls the idempotent logout endpoint without a refresh retry', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'token-1', user } satisfies AuthResponse))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });

    await login('user@example.com', 'password');
    await logout();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`${apiBaseUrl}/auth/logout`);
    const headers = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer token-1');
  });
});

describe('uploadAttachment', () => {
  it('refreshes the session on 401 and keeps the same Idempotency-Key', async () => {
    const instances: FakeXmlHttpRequest[] = [];

    class FakeXmlHttpRequest {
      static readonly instances = instances;
      readonly headers: Record<string, string> = {};
      readonly upload: { onprogress?: (event: ProgressEvent) => void } = {};
      status = 0;
      responseText = '';
      withCredentials = false;
      responseType = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;

      constructor() {
        instances.push(this);
      }

      open(): void {}

      setRequestHeader(name: string, value: string): void {
        this.headers[name] = value;
      }

      send(): void {}
    }

    vi.stubGlobal('XMLHttpRequest', FakeXmlHttpRequest);
    vi.stubGlobal('document', { cookie: 'csrf_token=csrf-1' });
    const fetchMock = vi.fn(async () =>
      jsonResponse({ accessToken: 'fresh-upload-token', user } satisfies AuthResponse),
    );
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['content'], 'file.txt', { type: 'text/plain' });
    const promise = uploadAttachment('entry-1', file, 'stable-key-123');

    const first = instances[0]!;
    first.status = 401;
    first.responseText = JSON.stringify({ code: 'UNAUTHORIZED', detail: 'Expired' });
    first.onload?.();

    await vi.waitFor(() => expect(instances).toHaveLength(2));
    const second = instances[1]!;
    expect(second.headers['Idempotency-Key']).toBe('stable-key-123');
    expect(first.headers['Idempotency-Key']).toBe('stable-key-123');
    expect(second.headers.Authorization).toBe('Bearer fresh-upload-token');

    second.status = 201;
    second.responseText = JSON.stringify({ id: 'attachment-1' });
    second.onload?.();

    await expect(promise).resolves.toMatchObject({ id: 'attachment-1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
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

describe('taxonomy admin endpoints', () => {
  it('builds the admin tags query with q and limit', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        items: [{ id: 'tag-1', name: 'js', slug: 'js', entriesCount: 3 }],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const response = await fetchAdminTags({ q: ' js ', limit: 200 });

    expect(response.items[0]?.entriesCount).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `${apiBaseUrl}/admin/tags?q=js&limit=200`,
      expect.anything(),
    );
  });

  it('creates, updates and deletes categories through the admin API', async () => {
    const category = {
      id: 'category-1',
      parentId: null,
      name: 'Backend',
      slug: 'backend',
      description: null,
      sortOrder: 1,
      children: [],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(category))
      .mockResolvedValueOnce(jsonResponse({ ...category, sortOrder: 2 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });

    await createCategory({ name: 'Backend', parentId: 'parent-1', sortOrder: 1 });
    await updateCategory('category-1', { parentId: null, description: null, sortOrder: 2 });
    await deleteCategory('category-1');

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${apiBaseUrl}/admin/categories`);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ name: 'Backend', parentId: 'parent-1', sortOrder: 1 }),
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`${apiBaseUrl}/admin/categories/category-1`);
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ parentId: null, description: null, sortOrder: 2 }),
    });
    expect(fetchMock.mock.calls[2]?.[0]).toBe(`${apiBaseUrl}/admin/categories/category-1`);
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: 'DELETE' });
  });

  it('renames, merges and deletes tags through the admin API', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ id: 'tag-1', name: 'javascript', slug: 'javascript' }))
      .mockResolvedValueOnce(jsonResponse({ id: 'tag-2', name: 'js', slug: 'js' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });

    await renameTag('tag-1', { name: 'JavaScript', slug: 'javascript' });
    await mergeTags({ sourceTagId: 'tag-1', targetTagId: 'tag-2' });
    await deleteTag('tag-1');

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${apiBaseUrl}/admin/tags/tag-1`);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ name: 'JavaScript', slug: 'javascript' }),
    });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`${apiBaseUrl}/admin/tags/merge`);
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ sourceTagId: 'tag-1', targetTagId: 'tag-2' }),
    });
    expect(fetchMock.mock.calls[2]?.[0]).toBe(`${apiBaseUrl}/admin/tags/tag-1`);
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: 'DELETE' });
  });
});

describe('entry lifecycle endpoints', () => {
  it('posts unpublish, hide and unhide requests and returns the entry', async () => {
    const entry = { id: 'entry-1', title: 'Запись', status: 'published' };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ...entry, status: 'draft' }))
      .mockResolvedValueOnce(jsonResponse({ ...entry, status: 'hidden' }))
      .mockResolvedValueOnce(jsonResponse({ ...entry, status: 'published' }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });

    const unpublished = await unpublishEntry('entry-1');
    const hidden = await hideEntry('entry-1');
    const unhidden = await unhideEntry('entry-1');

    expect(unpublished.status).toBe('draft');
    expect(hidden.status).toBe('hidden');
    expect(unhidden.status).toBe('published');

    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${apiBaseUrl}/entries/entry-1/unpublish`);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' });
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`${apiBaseUrl}/entries/entry-1/hide`);
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'POST' });
    expect(fetchMock.mock.calls[2]?.[0]).toBe(`${apiBaseUrl}/entries/entry-1/unhide`);
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: 'POST' });
  });
});

describe('downloadEntryMarkdown', () => {
  it('downloads markdown and prefers filename* from Content-Disposition', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        markdownResponse(
          '# Заголовок',
          `attachment; filename="fallback.md"; filename*=UTF-8''${encodeURIComponent('Запись — тест.md')}`,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await downloadEntryMarkdown(exportEntryId);

    expect(result.fileName).toBe('Запись — тест.md');
    expect(await result.blob.text()).toBe('# Заголовок');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `${apiBaseUrl}/entries/${exportEntryId}/export/markdown`,
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get('Authorization')).toBeNull();
  });

  it('falls back to filename and then to entry-<id>.md', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(markdownResponse('# A', 'attachment; filename="plain.md"'))
      .mockResolvedValueOnce(markdownResponse('# B'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(downloadEntryMarkdown(exportEntryId)).resolves.toMatchObject({
      fileName: 'plain.md',
    });
    await expect(downloadEntryMarkdown(exportEntryId)).resolves.toMatchObject({
      fileName: `entry-${exportEntryId}.md`,
    });
  });

  it('sends the current access token on export', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'token-1', user } satisfies AuthResponse))
      .mockResolvedValueOnce(markdownResponse('# A', 'attachment; filename="a.md"'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });

    await login('user@example.com', 'password');
    await downloadEntryMarkdown(exportEntryId);

    const headers = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer token-1');
  });

  it('refreshes the session once and retries after 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ code: 'UNAUTHORIZED', detail: 'Access token is missing' }, 401),
      )
      .mockResolvedValueOnce(
        jsonResponse({ accessToken: 'fresh-token', user } satisfies AuthResponse),
      )
      .mockResolvedValueOnce(markdownResponse('# A', 'attachment; filename="retry.md"'));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });

    const result = await downloadEntryMarkdown(exportEntryId);

    expect(result.fileName).toBe('retry.md');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `${apiBaseUrl}/entries/${exportEntryId}/export/markdown`,
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`${apiBaseUrl}/auth/refresh`);
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      `${apiBaseUrl}/entries/${exportEntryId}/export/markdown`,
    );
    const retryHeaders = fetchMock.mock.calls[2]?.[1]?.headers as Headers;
    expect(retryHeaders.get('Authorization')).toBe('Bearer fresh-token');
  });

  it('notifies about an expired session when refresh fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ code: 'UNAUTHORIZED', detail: 'Access token is missing' }, 401),
      )
      .mockResolvedValueOnce(
        jsonResponse({ code: 'UNAUTHORIZED', detail: 'Invalid refresh token' }, 401),
      );
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('document', { cookie: '' });
    const listener = vi.fn();
    const unsubscribe = subscribeToSessionExpired(listener);
    let caught: unknown;

    try {
      await downloadEntryMarkdown(exportEntryId).catch((error: unknown) => {
        caught = error;
      });

      expect(caught).toBeInstanceOf(ApiError);
      expect((caught as ApiError).status).toBe(401);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
    }
  });

  it('throws ApiError parsed from ProblemDetails and does not retry', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ code: 'ENTRY_NOT_FOUND', detail: 'Entry not found', errors: ['hidden'] }, 404),
    );
    vi.stubGlobal('fetch', fetchMock);
    let caught: unknown;

    try {
      await downloadEntryMarkdown(exportEntryId);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({
      status: 404,
      code: 'ENTRY_NOT_FOUND',
      message: 'Entry not found',
      errors: ['hidden'],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to a generic ApiError for non-JSON failures', async () => {
    const fetchMock = vi.fn(async () => new Response('oops', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    let caught: unknown;

    try {
      await downloadEntryMarkdown(exportEntryId);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect(caught).toMatchObject({
      status: 500,
      code: 'REQUEST_FAILED',
      message: 'Request failed with status 500',
    });
  });
});
