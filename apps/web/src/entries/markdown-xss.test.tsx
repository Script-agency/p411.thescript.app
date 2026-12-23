import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MarkdownPreview } from './MarkdownPreview';

function render(markdown: string): string {
  return renderToStaticMarkup(<MarkdownPreview markdown={markdown} />);
}

describe('MarkdownPreview XSS protection', () => {
  it('escapes raw HTML and event handlers', () => {
    const html = render(
      '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<div onclick="alert(1)">x</div>',
    );

    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<div onclick');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('does not create links or images with unsafe URL schemes', () => {
    const html = render(
      '[link](javascript:alert(1))\n\n![image](data:image/png;base64,AAAA)\n\n[link](vbscript:msgbox(1))',
    );

    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('src="data:');
    expect(html).not.toContain('href="vbscript:');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('<img ');
  });

  it('keeps safe links and escapes code blocks', () => {
    const html = render(
      '[docs](https://example.com/docs)\n\n```html\n<script>alert(1)</script>\n```',
    );

    expect(html).toContain('href="https://example.com/docs"');
    expect(html).not.toContain('<script');
    expect(html).toContain('code-block-pre');
    expect(html).toContain('&lt;');
  });
});
