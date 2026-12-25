import { describe, expect, it } from 'vitest';

import { sanitizeAuditMetadata } from './audit.service';

describe('sanitizeAuditMetadata', () => {
  it('redacts nested secrets without dropping safe fields', () => {
    const metadata = sanitizeAuditMetadata({
      previousRole: 'user',
      globalRole: 'admin',
      password: 'plain-password',
      nested: {
        accessToken: 'token-value',
        apiKey: 'api-key-value',
        safe: 'value',
      },
      items: [{ secret: 'nested-secret', count: 2 }],
    });

    expect(metadata).toEqual({
      previousRole: 'user',
      globalRole: 'admin',
      password: '[REDACTED]',
      nested: {
        accessToken: '[REDACTED]',
        apiKey: '[REDACTED]',
        safe: 'value',
      },
      items: [{ secret: '[REDACTED]', count: 2 }],
    });
  });
});
