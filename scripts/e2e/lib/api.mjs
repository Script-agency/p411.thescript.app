/**
 * API, Mailpit and seed helpers for QA-01 E2E.
 * Uses native fetch only (no runtime dependencies).
 */
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export class E2eApiError extends Error {
  constructor(status, body, method, path) {
    super(
      `API ${method} ${path} failed with ${status}: ${
        body?.detail ?? body?.message ?? JSON.stringify(body)
      }`,
    );
    this.status = status;
    this.code = body?.code ?? 'REQUEST_FAILED';
    this.detail = body?.detail ?? null;
    this.errors = body?.errors ?? null;
    this.body = body;
  }
}

function appendCookie(setCookies, cookies) {
  for (const raw of setCookies) {
    if (!raw) continue;
    const [pair, ...attributes] = raw.split(';');
    const separator = pair.indexOf('=');

    if (separator === -1) continue;

    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    const attributesLower = attributes.map((attribute) => attribute.trim().toLowerCase());
    const expired =
      value === '' ||
      attributesLower.some(
        (attribute) => attribute === 'max-age=0' || attribute.startsWith('max-age=-'),
      );

    if (expired) {
      cookies.delete(name);
    } else {
      cookies.set(name, value);
    }
  }
}

export class ApiClient {
  constructor(baseUrl = 'http://localhost:3000/api/v1') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.cookies = new Map();
    this.accessToken = null;
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  async request(method, path, options = {}) {
    const headers = new Headers(options.headers ?? {});
    const uppercaseMethod = method.toUpperCase();
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(uppercaseMethod);
    const useAuth = options.auth !== false && this.accessToken;

    if (options.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    if (useAuth) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }

    const cookieHeader = this.cookieHeader();

    if (cookieHeader) {
      headers.set('Cookie', cookieHeader);
    }

    if (unsafe && this.cookies.has('csrf_token')) {
      headers.set('X-CSRF-Token', this.cookies.get('csrf_token'));
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      method: uppercaseMethod,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const setCookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : response.headers.get('set-cookie')
          ? [response.headers.get('set-cookie')]
          : [];
    appendCookie(setCookies, this.cookies);

    const text = await response.text();
    let body = null;

    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    if (!response.ok) {
      throw new E2eApiError(response.status, body, uppercaseMethod, path);
    }

    return body;
  }

  async register(email, password, displayName) {
    return this.request('POST', '/auth/register', {
      auth: false,
      body: { email, password, displayName },
    });
  }

  async verifyEmail(token) {
    await this.request('POST', '/auth/email/verify', {
      auth: false,
      body: { token },
    });
  }

  async login(email, password) {
    const data = await this.request('POST', '/auth/login', {
      auth: false,
      body: { email, password },
    });
    this.accessToken = data.accessToken;
    return data;
  }

  async refresh() {
    const data = await this.request('POST', '/auth/refresh', { auth: false });
    this.accessToken = data.accessToken;
    return data;
  }

  async logout() {
    await this.request('POST', '/auth/logout');
    this.accessToken = null;
  }

  async requestPasswordReset(email) {
    await this.request('POST', '/auth/password/forgot', {
      auth: false,
      body: { email },
    });
  }

  async resetPassword(token, newPassword) {
    await this.request('POST', '/auth/password/reset', {
      auth: false,
      body: { token, newPassword },
    });
    this.accessToken = null;
  }

  async me() {
    return this.request('GET', '/me');
  }

  async createEntry(input, idempotencyKey = randomUUID()) {
    return this.request('POST', '/entries', {
      headers: { 'Idempotency-Key': idempotencyKey },
      body: input,
    });
  }

  async publishEntry(entryId) {
    return this.request('POST', `/entries/${entryId}/publish`);
  }

  async createComment(entryId, bodyMd) {
    return this.request('POST', `/entries/${entryId}/comments`, { body: { bodyMd } });
  }

  async fetchCategories() {
    return this.request('GET', '/categories', { auth: false });
  }

  async fetchTags() {
    return this.request('GET', '/tags', { auth: false });
  }

  async search(query) {
    const params = new URLSearchParams({ q: query });
    return this.request('GET', `/search?${params.toString()}`, { auth: false });
  }
}

export function loadDotEnv(root) {
  const envPath = resolve(root, '.env');

  if (!existsSync(envPath)) {
    return {};
  }

  const values = {};
  const content = readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (!line || line.startsWith('#')) continue;

    const separator = line.indexOf('=');

    if (separator <= 0) continue;

    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    values[key] = value;
  }

  return values;
}

export function runSeedAction(root, dotEnv, action, email) {
  const apiDir = resolve(root, 'apps/api');
  const scriptPath = resolve(apiDir, 'scripts/e2e-seed.mjs');
  const result = spawnSync(process.execPath, [scriptPath, action, email], {
    cwd: apiDir,
    env: { ...dotEnv, ...process.env },
    encoding: 'utf8',
  });

  if (result.status !== 0) {
    throw new Error(
      `Seed action ${action} for ${email} failed: ${(result.stderr || result.stdout || '').trim()}`,
    );
  }

  const lines = (result.stdout || '').trim().split(/\r?\n/).filter(Boolean);
  const last = lines.at(-1);
  return last ? JSON.parse(last) : null;
}

export function createMailpitClient(baseUrl = 'http://localhost:8025') {
  const origin = baseUrl.replace(/\/+$/, '');

  async function listMessages() {
    const response = await fetch(`${origin}/api/v1/messages?limit=100`);

    if (!response.ok) {
      throw new Error(`Mailpit list failed with ${response.status}`);
    }

    const data = await response.json();
    return data.messages ?? [];
  }

  async function getMessage(id) {
    const response = await fetch(`${origin}/api/v1/message/${encodeURIComponent(id)}`);

    if (!response.ok) {
      throw new Error(`Mailpit message ${id} failed with ${response.status}`);
    }

    return response.json();
  }

  function messageRecipients(message) {
    const recipients = [];

    if (Array.isArray(message.To)) {
      for (const to of message.To) {
        if (typeof to === 'string') {
          recipients.push(to);
        } else if (to && typeof to === 'object') {
          recipients.push(to.Address ?? to.address ?? '');
        }
      }
    }

    if (typeof message.To === 'string') {
      recipients.push(message.To);
    }

    return recipients.map((value) => value.toLowerCase());
  }

  function extractLink(message, pathSegment) {
    const text = `${message.Text ?? ''}\n${message.HTML ?? ''}`.replace(/&amp;/g, '&');
    const urlRegex = /https?:\/\/[^\s"'<>]+/g;
    const urls = text.match(urlRegex) ?? [];

    return (
      urls.find((url) => url.includes(`/${pathSegment}?`)) ??
      urls.find((url) => url.includes(pathSegment)) ??
      null
    );
  }

  async function waitForLink(email, pathSegment, options = {}) {
    const timeout = options.timeout ?? 30000;
    const excludeIds = options.excludeIds ?? new Set();
    const started = Date.now();
    const normalizedEmail = email.toLowerCase();
    let lastSeen = [];

    while (Date.now() - started < timeout) {
      const messages = await listMessages();
      lastSeen = messages.map((message) => message.ID ?? message.id);

      for (const summary of messages) {
        const id = summary.ID ?? summary.id;

        if (excludeIds.has(id)) continue;

        const recipients = messageRecipients(summary);

        if (!recipients.includes(normalizedEmail)) continue;

        const message = await getMessage(id);
        const link = extractLink(message, pathSegment);

        if (link) {
          const url = new URL(link);
          return {
            url: link,
            token: url.searchParams.get('token'),
            messageId: id,
            subject: message.Subject ?? summary.Subject ?? '',
          };
        }
      }

      await new Promise((resolveDelay) => setTimeout(resolveDelay, 400));
    }

    throw new Error(
      `Mailpit: no ${pathSegment} link for ${email} within ${timeout}ms (messages seen: ${lastSeen.join(', ') || 'none'})`,
    );
  }

  async function snapshotIds() {
    const messages = await listMessages();
    return new Set(messages.map((message) => message.ID ?? message.id));
  }

  return { listMessages, getMessage, waitForLink, snapshotIds };
}

export function uniqueEmail(prefix, runId) {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${runId}-${random}@example.com`.replace(/[^a-z0-9@._-]/gi, '').toLowerCase();
}

export function uniqueTitle(prefix, runId) {
  const random = Math.random().toString(36).slice(2, 7);
  return `${prefix} ${runId} ${random}`;
}

export async function createVerifiedUser(apiBaseUrl, mailpit, prefix, runId, options = {}) {
  const password = options.password ?? 'StrongPass123!';
  const displayName = options.displayName ?? `E2E ${prefix}`;
  const email = uniqueEmail(prefix, runId);
  const client = new ApiClient(apiBaseUrl);
  const before = await mailpit.snapshotIds();

  await client.register(email, password, displayName);
  const verification = await mailpit.waitForLink(email, 'verify-email', { excludeIds: before });

  if (!verification.token) {
    throw new Error('Verification link did not contain a token');
  }

  await client.verifyEmail(verification.token);
  return { email, password, displayName, api: client };
}
