import { API_PREFIX } from '@authority/shared';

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

interface ProblemDetails {
  code?: string;
  detail?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let accessToken: string | null = null;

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
    let problem: ProblemDetails | undefined;

    try {
      problem = (await response.json()) as ProblemDetails;
    } catch {
      problem = undefined;
    }

    throw new ApiError(
      response.status,
      problem?.code ?? 'REQUEST_FAILED',
      problem?.detail ?? `Request failed with status ${response.status}`,
    );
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

export async function refreshSession(): Promise<AuthResponse | null> {
  try {
    const response = await rawRequest<AuthResponse>('/auth/refresh', { method: 'POST' }, null);

    setAccessToken(response.accessToken);
    return response;
  } catch {
    setAccessToken(null);
    return null;
  }
}

async function logoutRequest(path: '/auth/logout' | '/auth/logout-all'): Promise<void> {
  try {
    await rawRequest<void>(path, { method: 'POST' }, getAccessToken());
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) {
      throw error;
    }

    const refreshed = await refreshSession();

    if (!refreshed) {
      throw error;
    }

    await rawRequest<void>(path, { method: 'POST' }, refreshed.accessToken);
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

export async function uploadAvatar(file: File): Promise<AuthUser> {
  const formData = new FormData();
  formData.append('avatar', file);

  return apiRequest<AuthUser>('/me/avatar', {
    method: 'POST',
    body: formData,
  });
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
    if (error instanceof ApiError && error.status === 401 && token && !NO_REFRESH_PATHS.has(path)) {
      const refreshed = await refreshSession();

      if (refreshed) {
        return rawRequest<T>(path, options, refreshed.accessToken);
      }
    }

    throw error;
  }
}
