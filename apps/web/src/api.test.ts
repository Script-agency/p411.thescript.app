import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  apiBaseUrl,
  apiRequest,
  clearAccessToken,
  createCategory,
  deleteCategory,
  deleteTag,
  fetchAdminTags,
  hideEntry,
  mergeTags,
  refreshSession,
  renameTag,
  subscribeToSessionExpired,
  unhideEntry,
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
