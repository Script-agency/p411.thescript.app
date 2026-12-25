const MAX_ERROR_LENGTH = 1000;

const URL_WITH_SECRET =
  /\bhttps?:\/\/[^\s"'<>]*(?:[?&](?:token|password|passwd|pwd|secret)=)[^\s"'<>]*/gi;
const QUERY_SECRET = /\b([?&]?(?:token|password|passwd|pwd|secret)=)[^&\s"'<>]+/gi;
const BEARER_TOKEN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const KEY_VALUE_SECRET =
  /\b(password|passwd|pwd|secret|token)\b(["']?)(\s*[:=]\s*)(["']?)[^"'\s,;&}]+/gi;

export interface MailErrorRedactionOptions {
  /**
   * Known secrets (raw token, rendered link) that may be echoed by an SMTP
   * provider or a queue error and must be removed verbatim.
   */
  secrets?: Array<string | null | undefined>;
}

/**
 * Produces a safe error message for logs, `lastError` and BullMQ failedReason:
 * known secrets, tokenized URLs, Bearer tokens and password-like values are
 * replaced with redaction markers.
 */
export function sanitizeMailError(error: unknown, options: MailErrorRedactionOptions = {}): string {
  let message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Mail delivery failed';

  const secrets = (options.secrets ?? [])
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .sort((left, right) => right.length - left.length);

  for (const secret of secrets) {
    message = message.split(secret).join('[REDACTED]');
  }

  message = message
    .replace(URL_WITH_SECRET, '[REDACTED_URL]')
    .replace(QUERY_SECRET, '$1[REDACTED]')
    .replace(BEARER_TOKEN, 'Bearer [REDACTED]')
    .replace(
      KEY_VALUE_SECRET,
      (_match, key: string, keyQuote: string, separator: string, valueQuote: string) =>
        `${key}${keyQuote}${separator}${valueQuote}[REDACTED]`,
    );

  message = message
    .replace(/[\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!message) {
    return 'Mail delivery failed';
  }

  return message.length > MAX_ERROR_LENGTH ? `${message.slice(0, MAX_ERROR_LENGTH - 1)}…` : message;
}
