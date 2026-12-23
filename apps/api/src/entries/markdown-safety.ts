import { BadRequestException } from '@nestjs/common';

const CODE_BLOCK_PATTERN = /```[\s\S]*?```/g;
const INLINE_CODE_PATTERN = /`[^`\n]*`/g;
const HTML_TAG_PATTERN = /<\/?([a-zA-Z][a-zA-Z0-9:-]*)([^<>]*)>/g;
const MARKDOWN_LINK_PATTERN = /!?\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
const REFERENCE_LINK_PATTERN = /^\s*\[[^\]]+\]:\s*(<[^>]+>|\S+)/gm;
const DANGEROUS_TAG_PATTERN =
  /<(?:script|iframe|object|embed|style|link|meta|base|svg|math|form|input|button|textarea|select|video|audio|source|track|img)\b/i;
const EVENT_HANDLER_PATTERN = /\son[a-z]+\s*=/i;
const DANGEROUS_SCHEME_PATTERN = /(?:javascript|data|vbscript):/i;

const DANGEROUS_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'style',
  'link',
  'meta',
  'base',
  'svg',
  'math',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'video',
  'audio',
  'source',
  'track',
  'img',
]);

const unsafeHtml = (): BadRequestException =>
  new BadRequestException({
    code: 'UNSAFE_MARKDOWN_HTML',
    detail: 'Raw HTML and event handlers are not allowed in Markdown',
  });

const unsafeUrl = (): BadRequestException =>
  new BadRequestException({
    code: 'UNSAFE_MARKDOWN_URL',
    detail: 'Unsafe URL scheme in Markdown link',
  });

function withoutCode(markdown: string): string {
  return markdown.replace(CODE_BLOCK_PATTERN, ' ').replace(INLINE_CODE_PATTERN, ' ');
}

function isSafeUrl(rawUrl: string): boolean {
  let url = rawUrl.trim();

  if (url.startsWith('<') && url.endsWith('>')) {
    url = url.slice(1, -1);
  }

  if (!url) {
    return false;
  }

  if (url.startsWith('/') || url.startsWith('#') || url.startsWith('./') || url.startsWith('../')) {
    return true;
  }

  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url);

  if (!scheme) {
    return true;
  }

  return ['http', 'https', 'mailto'].includes((scheme[1] ?? '').toLowerCase());
}

export function assertSafeMarkdown(markdown: string): void {
  const text = withoutCode(markdown);

  if (DANGEROUS_TAG_PATTERN.test(text) || /<(?:javascript|data|vbscript):/i.test(text)) {
    throw unsafeHtml();
  }

  for (const match of text.matchAll(HTML_TAG_PATTERN)) {
    const tagName = (match[1] ?? '').toLowerCase();
    const attributes = match[2] ?? '';

    if (
      DANGEROUS_TAGS.has(tagName) ||
      EVENT_HANDLER_PATTERN.test(attributes) ||
      DANGEROUS_SCHEME_PATTERN.test(attributes)
    ) {
      throw unsafeHtml();
    }
  }

  for (const match of text.matchAll(MARKDOWN_LINK_PATTERN)) {
    if (!isSafeUrl(match[1] ?? '')) {
      throw unsafeUrl();
    }
  }

  for (const match of text.matchAll(REFERENCE_LINK_PATTERN)) {
    if (!isSafeUrl(match[1] ?? '')) {
      throw unsafeUrl();
    }
  }
}
