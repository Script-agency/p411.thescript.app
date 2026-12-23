import type { Breadcrumb, ErrorEvent } from '@sentry/nestjs';

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|secret|token|authorization|cookie|api[-_]?key|private[-_]?key)/i;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

export function redactSensitiveData(
  value: unknown,
  seen: WeakSet<object> = new WeakSet<object>(),
  depth = 0,
): unknown {
  if (depth > 10) {
    return '[MAX_DEPTH]';
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, seen, depth + 1));
  }

  if (typeof value !== 'object' || value === null) {
    return value;
  }

  if (seen.has(value)) {
    return '[Circular]';
  }

  seen.add(value);

  const result: Record<string, unknown> = {};
  for (const [key, nestedValue] of Object.entries(value)) {
    result[key] = isSensitiveKey(key)
      ? '[REDACTED]'
      : redactSensitiveData(nestedValue, seen, depth + 1);
  }

  return result;
}

function redactHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [
      key,
      isSensitiveKey(key) ? '[REDACTED]' : value,
    ]),
  );
}

function redactQueryString(queryString: string): string {
  const params = new URLSearchParams(
    queryString.startsWith('?') ? queryString.slice(1) : queryString,
  );

  for (const key of new Set(params.keys())) {
    if (isSensitiveKey(key)) {
      params.set(key, '[REDACTED]');
    }
  }

  return params.toString();
}

export function sanitizeSentryEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    const request = { ...event.request };

    if (request.headers) {
      request.headers = redactHeaders(request.headers);
    }

    if (request.data !== undefined) {
      request.data = redactSensitiveData(request.data);
    }

    if (typeof request.query_string === 'string') {
      request.query_string = redactQueryString(request.query_string);
    }

    delete request.cookies;
    delete request.env;

    event.request = request;
  }

  if (event.extra) {
    event.extra = redactSensitiveData(event.extra) as Record<string, unknown>;
  }

  if (event.contexts) {
    event.contexts = redactSensitiveData(event.contexts) as ErrorEvent['contexts'];
  }

  if (event.tags) {
    event.tags = redactSensitiveData(event.tags) as ErrorEvent['tags'];
  }

  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((breadcrumb) => ({
      ...breadcrumb,
      data: breadcrumb.data
        ? (redactSensitiveData(breadcrumb.data) as Record<string, unknown>)
        : breadcrumb.data,
    }));
  }

  return event;
}

export function sanitizeSentryBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  if (!breadcrumb.data) {
    return breadcrumb;
  }

  return {
    ...breadcrumb,
    data: redactSensitiveData(breadcrumb.data) as Record<string, unknown>,
  };
}
