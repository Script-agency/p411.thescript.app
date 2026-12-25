const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isLocalHostname(hostname: string): boolean {
  return LOCAL_HOSTNAMES.has(hostname.toLowerCase());
}

/**
 * Mail links and production origins must use HTTPS. Plain HTTP is allowed only
 * for local development/docker origins (localhost, 127.0.0.1, ::1).
 */
export function isSecureWebOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);

    if (url.protocol === 'https:') {
      return true;
    }

    return url.protocol === 'http:' && isLocalHostname(url.hostname);
  } catch {
    return false;
  }
}

export function insecureWebOrigins(originList: string): string[] {
  return originList
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .filter((origin) => !isSecureWebOrigin(origin));
}
