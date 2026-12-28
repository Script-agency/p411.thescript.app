import { API_PREFIX } from '@authority/shared';

import {
  defaultMarkdownFileName,
  parseContentDispositionFileName,
  type EntryMarkdownDownload,
} from './entries/entry-export';

export const apiBaseUrl = import.meta.env.VITE_API_URL ?? `http://localhost:3000${API_PREFIX}`;

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  stack: string | null;
  theme: 'system' | 'light' | 'dark';
  globalRole: 'user' | 'admin';
  status: 'active' | 'blocked';
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

export interface AdminUserListResponse {
  items: AuthUser[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface AdminUserUpdateInput {
  status?: AuthUser['status'];
  globalRole?: AuthUser['globalRole'];
  revokeSessions?: boolean;
  initiatePasswordReset?: boolean;
}

export interface FilePolicySettings {
  allowedExtensions: string[];
  maxFileSizeBytes: number;
  maxArchiveSizeBytes: number;
}

export interface PlatformLimitsSettings {
  maxTagsPerEntry: number;
  maxTagLength: number;
  maxRoomParticipants: number;
  maxRoomsPerUser: number;
  restoreWindowDays: number;
  minPasswordLength: number;
}

export interface PlatformSettings {
  filePolicy: FilePolicySettings;
  limits: PlatformLimitsSettings;
}

export interface PlatformSettingsUpdateInput {
  filePolicy?: Partial<FilePolicySettings>;
  limits?: Partial<PlatformLimitsSettings>;
}

export interface AuditActor {
  id: string;
  email: string;
  displayName: string;
}

export interface AuditEvent {
  id: string;
  actorId: string | null;
  actor: AuditActor | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AuditListResponse {
  items: AuditEvent[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export type EntryStatus = 'draft' | 'published' | 'hidden' | 'deleted';
export type EntryType = 'article' | 'snippet';

export interface EntryTag {
  id: string;
  name: string;
  slug: string;
}

export interface EntryCategory {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface EntryAuthor {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  stack: string | null;
}

export interface EntrySummary {
  id: string;
  type: EntryType;
  title: string;
  description: string;
  authorId: string;
  author: EntryAuthor;
  categoryId: string | null;
  category: EntryCategory | null;
  roomId: string | null;
  status: EntryStatus;
  language: string | null;
  isOfficialTemplate: boolean;
  viewsCount: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  restoreUntil: string | null;
  tags: EntryTag[];
}

export interface EntryRecord extends EntrySummary {
  bodyMd: string;
}

export type AttachmentScanStatus = 'pending' | 'clean' | 'infected' | 'failed';
export type AttachmentKind = 'image' | 'file' | 'archive';

export interface AttachmentRecord {
  id: string;
  entryId: string;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  kind: AttachmentKind;
  scanStatus: AttachmentScanStatus;
  createdAt: string;
}

export interface AttachmentListResponse {
  items: AttachmentRecord[];
}

export interface CommentRecord {
  id: string;
  entryId: string;
  authorId: string;
  author: EntryAuthor;
  bodyMd: string;
  status: 'visible' | 'hidden' | 'deleted';
  createdAt: string;
  updatedAt: string;
}

export interface CommentListResponse {
  items: CommentRecord[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface EntryListResponse {
  items: EntrySummary[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface SearchResultItem extends EntrySummary {
  score: number | null;
  snippet: string;
  highlights: Record<string, string[]>;
}

export interface SearchResponse {
  items: SearchResultItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    nextCursor: string | null;
  };
}

export interface SearchSuggestion {
  type: 'entry' | 'tag' | 'query';
  value: string;
  label: string;
  target: string;
}

export interface SearchSuggestResponse {
  items: SearchSuggestion[];
}

export interface EntryUpdateInput {
  type?: EntryType;
  title?: string;
  description?: string;
  bodyMd?: string;
  categoryId?: string | null;
  language?: string | null;
  tags?: string[];
}

export interface EntryCreateInput {
  type: EntryType;
  title: string;
  description: string;
  bodyMd: string;
  categoryId?: string | null;
  language?: string | null;
  tags: string[];
}

export interface CategoryNode {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  children: CategoryNode[];
}

export interface CategoryCreateInput {
  name: string;
  slug?: string;
  description?: string;
  parentId?: string;
  sortOrder?: number;
}

export interface CategoryUpdateInput {
  name?: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
  sortOrder?: number;
}

export interface AdminTag {
  id: string;
  name: string;
  slug: string;
  entriesCount: number;
}

export type AdminTagSummary = Omit<AdminTag, 'entriesCount'>;

export interface AdminTagListResponse {
  items: AdminTag[];
}

export interface TagRenameInput {
  name?: string;
  slug?: string;
}

export interface TagMergeInput {
  sourceTagId: string;
  targetTagId: string;
}

interface ProblemDetails {
  code?: string;
  detail?: string;
  errors?: string[];
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly errors?: string[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let accessToken: string | null = null;
let refreshInFlight: Promise<AuthResponse | null> | null = null;

const REFRESH_CHANNEL_NAME = 'authority.auth.refresh';
const REFRESH_LOCK_NAME = 'authority.auth.refresh.lock';
const REFRESH_BROADCAST_KEY = 'authority.refresh.broadcast-at';

interface RefreshBroadcastMessage {
  type: 'refreshed';
  accessToken: string | null;
  user: AuthUser | null;
  at: number;
}

let refreshChannel: BroadcastChannel | null = null;
let refreshChannelInitialized = false;
let lastRefreshBroadcast: RefreshBroadcastMessage | null = null;
const refreshBroadcastListeners = new Set<(message: RefreshBroadcastMessage) => void>();

type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();

export function subscribeToSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);

  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

function notifySessionExpired(): void {
  for (const listener of sessionExpiredListeners) {
    listener();
  }
}

export function getAccessToken(): string | null {
  return accessToken;
}

function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function clearAccessToken(): void {
  accessToken = null;
}

function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  const cookie = document.cookie.split('; ').find((value) => value.startsWith(prefix));

  return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null;
}

function isUnsafeMethod(method: string): boolean {
  return !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
}

async function apiErrorFromResponse(response: Response): Promise<ApiError> {
  let problem: ProblemDetails | undefined;

  try {
    problem = (await response.json()) as ProblemDetails;
  } catch {
    problem = undefined;
  }

  return new ApiError(
    response.status,
    problem?.code ?? 'REQUEST_FAILED',
    problem?.detail ?? `Request failed with status ${response.status}`,
    problem?.errors,
  );
}

async function rawRequest<T>(
  path: string,
  options: RequestInit = {},
  token: string | null = accessToken,
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers = new Headers(options.headers);

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (isUnsafeMethod(method) && !headers.has('X-CSRF-Token')) {
    const csrfToken = readCookie('csrf_token');

    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken);
    }
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type');

  if (!contentType?.includes('application/json')) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const response = await rawRequest<AuthResponse>(
    '/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    },
    null,
  );

  setAccessToken(response.accessToken);
  return response;
}

export async function requestPasswordReset(email: string): Promise<void> {
  await rawRequest<void>(
    '/auth/password/forgot',
    {
      method: 'POST',
      body: JSON.stringify({ email }),
    },
    null,
  );
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  try {
    await rawRequest<void>(
      '/auth/password/reset',
      {
        method: 'POST',
        body: JSON.stringify({ token, newPassword }),
      },
      null,
    );
  } finally {
    clearAccessToken();
  }
}

export function refreshSession(): Promise<AuthResponse | null> {
  if (!refreshInFlight) {
    refreshInFlight = refreshSessionAcrossTabs().finally(() => {
      refreshInFlight = null;
    });
  }

  return refreshInFlight;
}

function getRefreshChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }

  if (refreshChannelInitialized) {
    return refreshChannel;
  }

  refreshChannelInitialized = true;

  try {
    refreshChannel = new BroadcastChannel(REFRESH_CHANNEL_NAME);
    refreshChannel.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as RefreshBroadcastMessage | null;

      if (!message || message.type !== 'refreshed' || typeof message.at !== 'number') {
        return;
      }

      lastRefreshBroadcast = message;

      // Keep already open tabs in sync without persisting the access token.
      if (message.accessToken && message.user) {
        setAccessToken(message.accessToken);
      } else {
        clearAccessToken();
      }

      for (const listener of [...refreshBroadcastListeners]) {
        listener(message);
      }
    });
  } catch {
    refreshChannel = null;
  }

  return refreshChannel;
}

function publishRefreshResult(result: AuthResponse | null): void {
  const message: RefreshBroadcastMessage = {
    type: 'refreshed',
    accessToken: result?.accessToken ?? null,
    user: result?.user ?? null,
    at: Date.now(),
  };

  lastRefreshBroadcast = message;

  try {
    window.localStorage.setItem(REFRESH_BROADCAST_KEY, String(message.at));
  } catch {
    // Storage may be unavailable; BroadcastChannel still delivers the message.
  }

  try {
    refreshChannel?.postMessage(message);
  } catch {
    // Ignore channel errors: the current tab still has its own result.
  }
}

function readLastBroadcastMarker(): number | null {
  try {
    const value = window.localStorage.getItem(REFRESH_BROADCAST_KEY);

    if (!value) {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function waitForRefreshBroadcast(
  since: number,
  timeoutMs = 2000,
): Promise<RefreshBroadcastMessage | null> {
  if (lastRefreshBroadcast && lastRefreshBroadcast.at >= since) {
    return Promise.resolve(lastRefreshBroadcast);
  }

  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      refreshBroadcastListeners.delete(handleMessage);
      resolve(
        lastRefreshBroadcast && lastRefreshBroadcast.at >= since ? lastRefreshBroadcast : null,
      );
    }, timeoutMs);

    function handleMessage(message: RefreshBroadcastMessage): void {
      if (message.at < since) {
        return;
      }

      window.clearTimeout(timer);
      refreshBroadcastListeners.delete(handleMessage);
      resolve(message);
    }

    refreshBroadcastListeners.add(handleMessage);
  });
}

async function refreshSessionAcrossTabs(): Promise<AuthResponse | null> {
  const channel = getRefreshChannel();

  if (!channel) {
    return requestRefreshSession();
  }

  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;

  if (!locks || typeof locks.request !== 'function') {
    const result = await requestRefreshSession();
    publishRefreshResult(result);
    return result;
  }

  const startedAt = Date.now();

  return (await locks.request(REFRESH_LOCK_NAME, async () => {
    const marker = readLastBroadcastMarker();

    // Another tab refreshed the session while this tab was waiting for the lock.
    if (marker !== null && marker >= startedAt - 25) {
      const message = await waitForRefreshBroadcast(startedAt - 25);

      if (message) {
        if (message.accessToken && message.user) {
          setAccessToken(message.accessToken);
          return { accessToken: message.accessToken, user: message.user };
        }

        clearAccessToken();
        return null;
      }
    }

    const result = await requestRefreshSession();
    publishRefreshResult(result);
    return result;
  })) as AuthResponse | null;
}

async function requestRefreshSession(): Promise<AuthResponse | null> {
  try {
    let response: AuthResponse;

    try {
      response = await rawRequest<AuthResponse>('/auth/refresh', { method: 'POST' }, null);
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        error.status !== 403 ||
        error.code !== 'CSRF_TOKEN_INVALID'
      ) {
        throw error;
      }

      // After a browser restart a persistent refresh cookie may survive while
      // the CSRF cookie is gone. The 403 response issues a fresh CSRF cookie,
      // so retry once with the now-readable token.
      response = await rawRequest<AuthResponse>('/auth/refresh', { method: 'POST' }, null);
    }

    setAccessToken(response.accessToken);
    return response;
  } catch {
    setAccessToken(null);
    return null;
  }
}

async function logoutRequest(path: '/auth/logout' | '/auth/logout-all'): Promise<void> {
  try {
    // The API logout is idempotent and clears the refresh cookie even when the
    // access token is expired or already revoked, so no refresh retry is needed.
    await rawRequest<void>(path, { method: 'POST' }, getAccessToken());
  } finally {
    setAccessToken(null);
  }
}

export async function logout(): Promise<void> {
  await logoutRequest('/auth/logout');
}

export async function logoutAll(): Promise<void> {
  await logoutRequest('/auth/logout-all');
}

export interface ProfileUpdateInput {
  displayName?: string;
  avatarUrl?: string;
  jobTitle?: string | null;
  stack?: string | null;
  theme?: AuthUser['theme'];
}

export async function updateProfile(input: ProfileUpdateInput): Promise<AuthUser> {
  return apiRequest<AuthUser>('/me', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function uploadAvatar(file: File): Promise<AuthUser> {
  const formData = new FormData();
  formData.append('avatar', file);

  return apiRequest<AuthUser>('/me/avatar', {
    method: 'POST',
    body: formData,
  });
}

export async function fetchCategories(): Promise<{ items: CategoryNode[] }> {
  return apiRequest<{ items: CategoryNode[] }>('/categories');
}

export async function autocompleteTags(query: string): Promise<{ items: EntryTag[] }> {
  const search = new URLSearchParams({ q: query });

  return apiRequest<{ items: EntryTag[] }>(`/tags/autocomplete?${search.toString()}`);
}

export async function createCategory(input: CategoryCreateInput): Promise<CategoryNode> {
  return apiRequest<CategoryNode>('/admin/categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateCategory(
  id: string,
  input: CategoryUpdateInput,
): Promise<CategoryNode> {
  return apiRequest<CategoryNode>(`/admin/categories/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteCategory(id: string): Promise<void> {
  await apiRequest<void>(`/admin/categories/${id}`, { method: 'DELETE' });
}

export async function fetchAdminTags(
  params: { q?: string; limit?: number } = {},
): Promise<AdminTagListResponse> {
  const search = new URLSearchParams();

  if (params.q?.trim()) {
    search.set('q', params.q.trim());
  }

  if (params.limit !== undefined) {
    search.set('limit', String(params.limit));
  }

  const query = search.toString();
  return apiRequest<AdminTagListResponse>(`/admin/tags${query ? `?${query}` : ''}`);
}

export async function renameTag(id: string, input: TagRenameInput): Promise<AdminTagSummary> {
  return apiRequest<AdminTagSummary>(`/admin/tags/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function mergeTags(input: TagMergeInput): Promise<AdminTagSummary> {
  return apiRequest<AdminTagSummary>('/admin/tags/merge', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function deleteTag(id: string): Promise<void> {
  await apiRequest<void>(`/admin/tags/${id}`, { method: 'DELETE' });
}

export async function createEntry(
  input: EntryCreateInput,
  idempotencyKey: string,
): Promise<EntryRecord> {
  return apiRequest<EntryRecord>('/entries', {
    method: 'POST',
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(input),
  });
}

export async function fetchEntries(params: {
  page?: number;
  pageSize?: number;
  limit?: number;
  q?: string;
  type?: EntryType;
  categoryId?: string;
  authorId?: string;
  dateFrom?: string;
  dateTo?: string;
  language?: string;
  tag?: string;
  tags?: string[];
  tagsMode?: 'and' | 'or';
  isTemplate?: boolean;
  sort?: string;
}): Promise<EntryListResponse> {
  const search = new URLSearchParams();

  if (params.page) {
    search.set('page', String(params.page));
  }

  if (params.pageSize) {
    search.set('pageSize', String(params.pageSize));
  }

  if (params.limit) {
    search.set('limit', String(params.limit));
  }

  if (params.q) {
    search.set('q', params.q);
  }

  if (params.type) {
    search.set('type', params.type);
  }

  if (params.categoryId) {
    search.set('categoryId', params.categoryId);
  }

  if (params.authorId) {
    search.set('authorId', params.authorId);
  }

  if (params.language) {
    search.set('language', params.language);
  }

  if (params.dateFrom) {
    search.set('dateFrom', params.dateFrom);
  }

  if (params.dateTo) {
    search.set('dateTo', params.dateTo);
  }

  if (params.tag) {
    search.set('tag', params.tag);
  }

  if (params.tags && params.tags.length > 0) {
    search.set('tags', params.tags.join(','));
  }

  if (params.tagsMode) {
    search.set('tagsMode', params.tagsMode);
  }

  if (params.isTemplate !== undefined) {
    search.set('isTemplate', String(params.isTemplate));
  }

  if (params.sort) {
    search.set('sort', params.sort);
  }

  const query = search.toString();
  return apiRequest<EntryListResponse>(`/entries${query ? `?${query}` : ''}`);
}

export async function searchEntries(params: {
  q?: string;
  page?: number;
  limit?: number;
  cursor?: string;
  sort?: string;
  categoryId?: string;
  tags?: string[];
  tagsMode?: 'and' | 'or';
  authorId?: string;
  dateFrom?: string;
  dateTo?: string;
  type?: EntryType;
  language?: string;
  isTemplate?: boolean;
}): Promise<SearchResponse> {
  const search = new URLSearchParams();

  if (params.q) {
    search.set('q', params.q);
  }

  if (params.page) {
    search.set('page', String(params.page));
  }

  if (params.limit) {
    search.set('limit', String(params.limit));
  }

  if (params.cursor) {
    search.set('cursor', params.cursor);
  }

  if (params.sort) {
    search.set('sort', params.sort);
  }

  if (params.categoryId) {
    search.set('categoryId', params.categoryId);
  }

  if (params.tags && params.tags.length > 0) {
    search.set('tags', params.tags.join(','));
    search.set('tagsMode', params.tagsMode ?? 'and');
  } else if (params.tagsMode) {
    search.set('tagsMode', params.tagsMode);
  }

  if (params.authorId) {
    search.set('authorId', params.authorId);
  }

  if (params.dateFrom) {
    search.set('dateFrom', params.dateFrom);
  }

  if (params.dateTo) {
    search.set('dateTo', params.dateTo);
  }

  if (params.type) {
    search.set('type', params.type);
  }

  if (params.language) {
    search.set('language', params.language);
  }

  if (params.isTemplate !== undefined) {
    search.set('isTemplate', String(params.isTemplate));
  }

  const query = search.toString();
  return apiRequest<SearchResponse>(`/search${query ? `?${query}` : ''}`);
}

export async function fetchSearchSuggestions(
  q: string,
  limit = 10,
): Promise<SearchSuggestResponse> {
  const search = new URLSearchParams({ q, limit: String(limit) });

  return apiRequest<SearchSuggestResponse>(`/search/suggest?${search.toString()}`);
}

export async function fetchMyEntries(params: {
  page?: number;
  pageSize?: number;
  status?: EntryStatus;
  type?: EntryType;
  sort?: string;
}): Promise<EntryListResponse> {
  const search = new URLSearchParams();

  if (params.page) {
    search.set('page', String(params.page));
  }

  if (params.pageSize) {
    search.set('pageSize', String(params.pageSize));
  }

  if (params.status) {
    search.set('status', params.status);
  }

  if (params.type) {
    search.set('type', params.type);
  }

  if (params.sort) {
    search.set('sort', params.sort);
  }

  const query = search.toString();

  return apiRequest<EntryListResponse>(`/me/entries${query ? `?${query}` : ''}`);
}

export async function fetchAdminUsers(params: {
  page?: number;
  pageSize?: number;
  q?: string;
  role?: AuthUser['globalRole'];
  status?: AuthUser['status'];
  sort?: string;
}): Promise<AdminUserListResponse> {
  const search = new URLSearchParams();

  if (params.page) {
    search.set('page', String(params.page));
  }

  if (params.pageSize) {
    search.set('pageSize', String(params.pageSize));
  }

  if (params.q?.trim()) {
    search.set('q', params.q.trim());
  }

  if (params.role) {
    search.set('role', params.role);
  }

  if (params.status) {
    search.set('status', params.status);
  }

  if (params.sort) {
    search.set('sort', params.sort);
  }

  const query = search.toString();
  return apiRequest<AdminUserListResponse>(`/admin/users${query ? `?${query}` : ''}`);
}

export async function updateAdminUser(id: string, input: AdminUserUpdateInput): Promise<AuthUser> {
  return apiRequest<AuthUser>(`/admin/users/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function fetchAuditEvents(params: {
  page?: number;
  pageSize?: number;
  actorId?: string;
  actor?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<AuditListResponse> {
  const search = new URLSearchParams();

  if (params.page) {
    search.set('page', String(params.page));
  }

  if (params.pageSize) {
    search.set('pageSize', String(params.pageSize));
  }

  if (params.actorId) {
    search.set('actorId', params.actorId);
  }

  if (params.actor?.trim()) {
    search.set('actor', params.actor.trim());
  }

  if (params.action?.trim()) {
    search.set('action', params.action.trim());
  }

  if (params.targetType?.trim()) {
    search.set('targetType', params.targetType.trim());
  }

  if (params.targetId?.trim()) {
    search.set('targetId', params.targetId.trim());
  }

  if (params.dateFrom) {
    search.set('dateFrom', params.dateFrom);
  }

  if (params.dateTo) {
    search.set('dateTo', params.dateTo);
  }

  const query = search.toString();
  return apiRequest<AuditListResponse>(`/admin/audit${query ? `?${query}` : ''}`);
}

export async function fetchPublicSettings(): Promise<PlatformSettings> {
  return apiRequest<PlatformSettings>('/settings/public');
}

export async function fetchPlatformSettings(): Promise<PlatformSettings> {
  return apiRequest<PlatformSettings>('/admin/settings');
}

export async function updatePlatformSettings(
  input: PlatformSettingsUpdateInput,
): Promise<PlatformSettings> {
  return apiRequest<PlatformSettings>('/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function fetchEntry(id: string): Promise<EntryRecord> {
  return apiRequest<EntryRecord>(`/entries/${id}`);
}

async function requestEntryMarkdown(id: string, token: string | null): Promise<Response> {
  const headers = new Headers();

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${apiBaseUrl}/entries/${id}/export/markdown`, {
    method: 'GET',
    headers,
    credentials: 'include',
  });

  if (!response.ok) {
    throw await apiErrorFromResponse(response);
  }

  return response;
}

export async function downloadEntryMarkdown(id: string): Promise<EntryMarkdownDownload> {
  let response: Response;

  try {
    response = await requestEntryMarkdown(id, getAccessToken());
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) {
      throw error;
    }

    const refreshed = await refreshSession();

    if (!refreshed) {
      notifySessionExpired();
      throw error;
    }

    response = await requestEntryMarkdown(id, refreshed.accessToken);
  }

  const blob = await response.blob();
  const fallbackFileName = defaultMarkdownFileName(id);
  const fileName = parseContentDispositionFileName(
    response.headers.get('content-disposition'),
    fallbackFileName,
  );

  return { blob, fileName };
}

export async function fetchAttachments(entryId: string): Promise<AttachmentListResponse> {
  return apiRequest<AttachmentListResponse>(`/entries/${entryId}/attachments`);
}

export async function fetchAttachmentLink(attachmentId: string): Promise<string> {
  const response = await apiRequest<{ url: string }>(`/attachments/${attachmentId}/link`);

  return resolveApiUrl(response.url);
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const base = /^https?:\/\//i.test(apiBaseUrl)
    ? apiBaseUrl
    : typeof window !== 'undefined'
      ? window.location.origin
      : 'http://localhost';
  return new URL(path, base).toString();
}

export function uploadAttachment(
  entryId: string,
  file: File,
  idempotencyKey: string,
  onProgress?: (percent: number) => void,
): Promise<AttachmentRecord> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file);
    let settled = false;

    const finish = (callback: () => void) => {
      if (settled) {
        return;
      }

      settled = true;
      callback();
    };

    const send = (token: string | null, allowRefresh: boolean): void => {
      const request = new XMLHttpRequest();

      request.open('POST', `${apiBaseUrl}/entries/${entryId}/attachments`);
      request.withCredentials = true;
      request.responseType = 'text';

      if (token) {
        request.setRequestHeader('Authorization', `Bearer ${token}`);
      }

      const csrfToken = readCookie('csrf_token');

      if (csrfToken) {
        request.setRequestHeader('X-CSRF-Token', csrfToken);
      }

      request.setRequestHeader('Idempotency-Key', idempotencyKey);

      request.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress?.(Math.round((event.loaded / event.total) * 100));
        }
      };

      request.onload = () => {
        let body: unknown;

        try {
          body = request.responseText ? JSON.parse(request.responseText) : null;
        } catch {
          body = null;
        }

        const problem = body as ProblemDetails | null;
        const error = new ApiError(
          request.status,
          problem?.code ?? 'REQUEST_FAILED',
          problem?.detail ?? `Request failed with status ${request.status}`,
        );

        if (request.status === 401 && allowRefresh) {
          void refreshSession()
            .then((refreshed) => {
              if (!refreshed) {
                notifySessionExpired();
                finish(() => reject(error));
                return;
              }

              send(refreshed.accessToken, false);
            })
            .catch(() => {
              finish(() => reject(error));
            });
          return;
        }

        if (request.status >= 200 && request.status < 300) {
          finish(() => resolve(body as AttachmentRecord));
          return;
        }

        finish(() => reject(error));
      };

      request.onerror = () => {
        finish(() => reject(new ApiError(0, 'NETWORK_ERROR', 'Не удалось загрузить файл')));
      };

      request.onabort = () => {
        finish(() => reject(new ApiError(0, 'UPLOAD_ABORTED', 'Загрузка отменена')));
      };

      request.send(formData);
    };

    send(getAccessToken(), true);
  });
}

export async function updateEntry(id: string, input: EntryUpdateInput): Promise<EntryRecord> {
  return apiRequest<EntryRecord>(`/entries/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteEntry(id: string): Promise<void> {
  await apiRequest<void>(`/entries/${id}`, { method: 'DELETE' });
}

export async function publishEntry(id: string): Promise<EntryRecord> {
  return apiRequest<EntryRecord>(`/entries/${id}/publish`, { method: 'POST' });
}

export async function unpublishEntry(id: string): Promise<EntryRecord> {
  return apiRequest<EntryRecord>(`/entries/${id}/unpublish`, { method: 'POST' });
}

export async function hideEntry(id: string): Promise<EntryRecord> {
  return apiRequest<EntryRecord>(`/entries/${id}/hide`, { method: 'POST' });
}

export async function unhideEntry(id: string): Promise<EntryRecord> {
  return apiRequest<EntryRecord>(`/entries/${id}/unhide`, { method: 'POST' });
}

export async function restoreEntry(id: string): Promise<EntryRecord> {
  return apiRequest<EntryRecord>(`/entries/${id}/restore`, { method: 'POST' });
}

export async function fetchComments(
  entryId: string,
  params: { page?: number; pageSize?: number } = {},
): Promise<CommentListResponse> {
  const search = new URLSearchParams();

  if (params.page) {
    search.set('page', String(params.page));
  }

  if (params.pageSize) {
    search.set('pageSize', String(params.pageSize));
  }

  const query = search.toString();
  return apiRequest<CommentListResponse>(`/entries/${entryId}/comments${query ? `?${query}` : ''}`);
}

export async function createComment(entryId: string, bodyMd: string): Promise<CommentRecord> {
  return apiRequest<CommentRecord>(`/entries/${entryId}/comments`, {
    method: 'POST',
    body: JSON.stringify({ bodyMd }),
  });
}

export async function updateComment(id: string, bodyMd: string): Promise<CommentRecord> {
  return apiRequest<CommentRecord>(`/comments/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ bodyMd }),
  });
}

export async function deleteComment(id: string): Promise<void> {
  await apiRequest<void>(`/comments/${id}`, { method: 'DELETE' });
}

const NO_REFRESH_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/email/verify',
  '/auth/email/resend',
  '/auth/password/forgot',
  '/auth/password/reset',
]);

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getAccessToken();

  try {
    return await rawRequest<T>(path, options, token);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && !NO_REFRESH_PATHS.has(path)) {
      const refreshed = await refreshSession();

      if (refreshed) {
        return rawRequest<T>(path, options, refreshed.accessToken);
      }

      notifySessionExpired();
    }

    throw error;
  }
}
