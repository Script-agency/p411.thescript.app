export interface EntryMarkdownDownload {
  blob: Blob;
  fileName: string;
}

const EXTENDED_FILENAME_PATTERN = /(?:^|[;\s])filename\*\s*=\s*("(?:[^"\\]|\\.)*"|[^;]*)/i;
const FILENAME_PATTERN = /(?:^|[;\s])filename\s*=\s*("(?:[^"\\]|\\.)*"|[^;]*)/i;

export function defaultMarkdownFileName(entryId: string): string {
  const safeId = entryId
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return `entry-${safeId || 'unknown'}.md`;
}

function stripControlCharacters(value: string): string {
  let result = '';

  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;

    if (code >= 0x20 && code !== 0x7f) {
      result += char;
    }
  }

  return result;
}

export function sanitizeDownloadFileName(raw: string): string | null {
  const baseName = raw.split(/[\\/]/).pop() ?? '';
  const cleaned = stripControlCharacters(baseName)
    .replace(/[<>:"|?*]/g, '_')
    .trim()
    .replace(/[. ]+$/g, '');

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return null;
  }

  return cleaned;
}

function decodeExtendedFilename(raw: string): string | null {
  let value = raw.trim();

  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1);
  }

  const parts = /^([^']*)'([^']*)'([\s\S]*)$/.exec(value);

  if (parts) {
    const charset = (parts[1] ?? '').trim().toLowerCase();

    if (charset && charset !== 'utf-8' && charset !== 'utf8') {
      return null;
    }

    try {
      return decodeURIComponent(parts[3] ?? '');
    } catch {
      return null;
    }
  }

  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function decodeRegularFilename(raw: string): string | null {
  const value = raw.trim();

  if (!value) {
    return null;
  }

  if (value.startsWith('"')) {
    if (value.length < 2 || !value.endsWith('"')) {
      return null;
    }

    return value.slice(1, -1).replace(/\\(.)/g, '$1');
  }

  return value;
}

export function parseContentDispositionFileName(
  header: string | null | undefined,
  fallbackFileName: string,
): string {
  if (!header) {
    return fallbackFileName;
  }

  const extendedMatch = EXTENDED_FILENAME_PATTERN.exec(header);

  if (extendedMatch?.[1]) {
    const decoded = decodeExtendedFilename(extendedMatch[1]);
    const safeName = decoded ? sanitizeDownloadFileName(decoded) : null;

    if (safeName) {
      return safeName;
    }
  }

  const regularMatch = FILENAME_PATTERN.exec(header);

  if (regularMatch?.[1]) {
    const decoded = decodeRegularFilename(regularMatch[1]);
    const safeName = decoded ? sanitizeDownloadFileName(decoded) : null;

    if (safeName) {
      return safeName;
    }
  }

  return fallbackFileName;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return;
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = objectUrl;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);

  try {
    link.click();
  } finally {
    document.body.removeChild(link);
    URL.revokeObjectURL(objectUrl);
  }
}
