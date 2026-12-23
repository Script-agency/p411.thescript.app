import { useMemo, type ReactNode } from 'react';

import { CodeBlock } from './CodeBlock';

type MarkdownBlock =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'code'; language: string; code: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'hr' };

const SAFE_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
const SAFE_IMAGE_PROTOCOLS = new Set(['http:', 'https:']);

export function safeMarkdownUrl(rawUrl: string, image = false): string | null {
  const url = rawUrl.trim();

  if (!url) {
    return null;
  }

  try {
    const parsed = new URL(url, 'http://authority.local');
    const allowed = image ? SAFE_IMAGE_PROTOCOLS : SAFE_LINK_PROTOCOLS;

    return allowed.has(parsed.protocol) ? url : null;
  } catch {
    return null;
  }
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index] ?? '';
  const trimmed = line.trim();

  if (!trimmed) {
    return true;
  }

  return (
    /^```/.test(trimmed) ||
    /^#{1,6}\s/.test(trimmed) ||
    /^>\s?/.test(trimmed) ||
    /^[-*+]\s+/.test(trimmed) ||
    /^\d+\.\s+/.test(trimmed) ||
    /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed) ||
    (trimmed.includes('|') && isTableSeparator(lines[index + 1] ?? ''))
  );
}

function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];

      index += 1;

      while (index < lines.length && !(lines[index] ?? '').trim().startsWith('```')) {
        codeLines.push(lines[index] ?? '');
        index += 1;
      }

      if (index < lines.length) {
        index += 1;
      }

      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);

    if (heading) {
      blocks.push({ type: 'heading', level: heading[1]?.length ?? 1, text: heading[2] ?? '' });
      index += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      index += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];

      while (index < lines.length && (lines[index] ?? '').trim().startsWith('>')) {
        quoteLines.push((lines[index] ?? '').trim().replace(/^>\s?/, ''));
        index += 1;
      }

      blocks.push({ type: 'quote', text: quoteLines.join(' ') });
      continue;
    }

    if (trimmed.includes('|') && isTableSeparator(lines[index + 1] ?? '')) {
      const headers = splitTableRow(line);
      const rows: string[][] = [];

      index += 2;

      while (
        index < lines.length &&
        (lines[index] ?? '').trim() &&
        (lines[index] ?? '').includes('|')
      ) {
        rows.push(splitTableRow(lines[index] ?? ''));
        index += 1;
      }

      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    const unordered = /^\s*[-*+]\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+\.\s+(.*)$/.exec(line);

    if (unordered || ordered) {
      const isOrdered = Boolean(ordered);
      const items: string[] = [];

      while (index < lines.length) {
        const item = isOrdered
          ? /^\s*\d+\.\s+(.*)$/.exec(lines[index] ?? '')
          : /^\s*[-*+]\s+(.*)$/.exec(lines[index] ?? '');

        if (!item) {
          break;
        }

        items.push(item[1] ?? '');
        index += 1;
      }

      blocks.push({ type: 'list', ordered: isOrdered, items });
      continue;
    }

    const paragraphLines: string[] = [];

    while (index < lines.length && !isBlockStart(lines, index)) {
      paragraphLines.push((lines[index] ?? '').trim());
      index += 1;
    }

    if (paragraphLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paragraphLines.join(' ') });
    } else {
      index += 1;
    }
  }

  return blocks;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let index = 0;
  let key = 0;
  const nextKey = (): string => `${keyPrefix}-${key++}`;

  while (index < text.length) {
    const rest = text.slice(index);

    if (rest.startsWith('`')) {
      const end = rest.indexOf('`', 1);

      if (end > 0) {
        nodes.push(<code key={nextKey()}>{rest.slice(1, end)}</code>);
        index += end + 1;
        continue;
      }
    }

    if (rest.startsWith('![')) {
      const labelEnd = rest.indexOf('](', 2);
      const urlEnd = labelEnd >= 0 ? rest.indexOf(')', labelEnd + 2) : -1;

      if (labelEnd > 0 && urlEnd > labelEnd) {
        const alt = rest.slice(2, labelEnd);
        const url = rest.slice(labelEnd + 2, urlEnd);
        const safeUrl = safeMarkdownUrl(url, true);

        nodes.push(
          safeUrl ? (
            <img key={nextKey()} src={safeUrl} alt={alt} loading="lazy" />
          ) : (
            <span key={nextKey()}>{alt}</span>
          ),
        );
        index += urlEnd + 1;
        continue;
      }
    }

    if (rest.startsWith('[')) {
      const labelEnd = rest.indexOf('](', 1);
      const urlEnd = labelEnd >= 0 ? rest.indexOf(')', labelEnd + 2) : -1;

      if (labelEnd > 0 && urlEnd > labelEnd) {
        const label = rest.slice(1, labelEnd);
        const url = rest.slice(labelEnd + 2, urlEnd);
        const safeUrl = safeMarkdownUrl(url);

        nodes.push(
          safeUrl ? (
            <a key={nextKey()} href={safeUrl} target="_blank" rel="noopener noreferrer nofollow">
              {renderInline(label, nextKey())}
            </a>
          ) : (
            <span key={nextKey()}>{label}</span>
          ),
        );
        index += urlEnd + 1;
        continue;
      }
    }

    if (rest.startsWith('**')) {
      const end = rest.indexOf('**', 2);

      if (end > 0) {
        nodes.push(<strong key={nextKey()}>{renderInline(rest.slice(2, end), nextKey())}</strong>);
        index += end + 2;
        continue;
      }
    }

    if (rest.startsWith('__')) {
      const end = rest.indexOf('__', 2);

      if (end > 0) {
        nodes.push(<strong key={nextKey()}>{renderInline(rest.slice(2, end), nextKey())}</strong>);
        index += end + 2;
        continue;
      }
    }

    if (rest.startsWith('*')) {
      const end = rest.indexOf('*', 1);

      if (end > 0) {
        nodes.push(<em key={nextKey()}>{renderInline(rest.slice(1, end), nextKey())}</em>);
        index += end + 1;
        continue;
      }
    }

    if (rest.startsWith('_')) {
      const end = rest.indexOf('_', 1);

      if (end > 0) {
        nodes.push(<em key={nextKey()}>{renderInline(rest.slice(1, end), nextKey())}</em>);
        index += end + 1;
        continue;
      }
    }

    const nextMarker = rest.slice(1).search(/[`![\]*_]/);

    if (nextMarker === -1) {
      nodes.push(rest);
      break;
    }

    const chunk = rest.slice(0, nextMarker + 1);
    nodes.push(chunk);
    index += chunk.length;
  }

  return nodes;
}

function renderBlock(block: MarkdownBlock, index: number): ReactNode {
  const key = `block-${index}`;

  switch (block.type) {
    case 'heading': {
      const Heading = `h${Math.min(6, Math.max(1, block.level))}` as
        'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';

      return <Heading key={key}>{renderInline(block.text, key)}</Heading>;
    }
    case 'code':
      return <CodeBlock code={block.code} language={block.language} key={key} />;
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul';

      return (
        <List key={key}>
          {block.items.map((item, itemIndex) => (
            <li key={`${key}-${itemIndex}`}>{renderInline(item, `${key}-${itemIndex}`)}</li>
          ))}
        </List>
      );
    }
    case 'quote':
      return <blockquote key={key}>{renderInline(block.text, key)}</blockquote>;
    case 'table':
      return (
        <div className="markdown-table-wrap" key={key}>
          <table>
            <thead>
              <tr>
                {block.headers.map((header, headerIndex) => (
                  <th key={`${key}-h-${headerIndex}`}>
                    {renderInline(header, `${key}-h-${headerIndex}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={`${key}-r-${rowIndex}`}>
                  {row.map((cell, cellIndex) => (
                    <td key={`${key}-r-${rowIndex}-${cellIndex}`}>
                      {renderInline(cell, `${key}-r-${rowIndex}-${cellIndex}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'hr':
      return <hr key={key} />;
    default:
      return <p key={key}>{renderInline(block.text, key)}</p>;
  }
}

export function MarkdownPreview({ markdown }: { markdown: string }) {
  const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown]);

  if (blocks.length === 0) {
    return <p className="muted">Предпросмотр пока пуст.</p>;
  }

  return <div className="markdown-preview">{blocks.map(renderBlock)}</div>;
}
