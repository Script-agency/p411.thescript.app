import { describe, expect, it } from 'vitest';

import { safeMarkdownUrl } from './MarkdownPreview';

describe('safeMarkdownUrl', () => {
  it('allows http, https, mailto and relative links', () => {
    expect(safeMarkdownUrl('https://example.com')).toBe('https://example.com');
    expect(safeMarkdownUrl('http://example.com')).toBe('http://example.com');
    expect(safeMarkdownUrl('mailto:user@example.com')).toBe('mailto:user@example.com');
    expect(safeMarkdownUrl('/api/v1/entries/1')).toBe('/api/v1/entries/1');
  });

  it('rejects script and data URLs', () => {
    expect(safeMarkdownUrl('javascript:alert(1)')).toBeNull();
    expect(safeMarkdownUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(safeMarkdownUrl('vbscript:msgbox(1)')).toBeNull();
  });

  it('does not allow mailto for images', () => {
    expect(safeMarkdownUrl('mailto:user@example.com', true)).toBeNull();
    expect(safeMarkdownUrl('https://example.com/avatar.png', true)).toBe(
      'https://example.com/avatar.png',
    );
  });
});
