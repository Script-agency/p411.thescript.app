import { slugify } from '../common/text/slugify';

export type ExportableEntry = {
  id: string;
  title: string;
  description: string;
  type: 'article' | 'snippet';
  status: 'draft' | 'published' | 'hidden' | 'deleted';
  author: { displayName: string };
  category: { name: string } | null;
  tags: Array<{ name: string }>;
  language: string | null;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  deletedAt: Date | null;
  restoreUntil: Date | null;
  isOfficialTemplate: boolean;
  bodyMd: string;
};

export type EntryMarkdownExport = {
  markdown: string;
  /** ASCII-safe name for the `filename="..."` parameter. */
  asciiFileName: string;
  /** Cleaned UTF-8 name (with `.md`) before RFC 5987 encoding. */
  utf8FileName: string;
  /** RFC 5987 percent-encoded value for `filename*=UTF-8''...`. */
  encodedFileName: string;
  contentDisposition: string;
};

const TYPE_LABELS: Record<ExportableEntry['type'], string> = {
  article: 'Статья',
  snippet: 'Фрагмент кода',
};

const STATUS_LABELS: Record<ExportableEntry['status'], string> = {
  draft: 'Черновик',
  published: 'Опубликована',
  hidden: 'Скрыта',
  deleted: 'Удалена',
};

function singleLine(value: string): string {
  return value
    .replace(/[\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeDescription(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[\p{Cc}]+/gu, (characters) =>
      [...characters].filter((character) => character === '\n' || character === '\t').join(''),
    )
    .replace(/[ \t]+$/gm, '')
    .trim();
}

function formatDate(value: Date): string {
  return value.toISOString();
}

function shortId(id: string): string {
  return (
    id
      .replace(/[^a-zA-Z0-9]/g, '')
      .toLowerCase()
      .slice(0, 8) || 'entry'
  );
}

function cleanTitleForFileName(title: string): string {
  const cleaned = title
    .replace(/[\p{Cc}]+/gu, ' ')
    .replace(/[\\/]/g, ' ')
    .replace(/["'<>:|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .trim();
  // Slice by code points so a surrogate pair (emoji) is never split before
  // RFC 5987 percent-encoding.
  const limited = [...cleaned].slice(0, 100).join('');

  return limited.replace(/^\.+/, '').replace(/\.+$/, '').trim();
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function buildFileNames(
  title: string,
  id: string,
): Pick<EntryMarkdownExport, 'asciiFileName' | 'utf8FileName' | 'encodedFileName'> {
  const fallbackBase = `entry-${shortId(id)}`;
  const asciiBase = slugify(title, 80) || fallbackBase;
  const utf8Base = cleanTitleForFileName(title) || fallbackBase;
  const asciiFileName = `${asciiBase}.md`;
  const utf8FileName = `${utf8Base}.md`;

  return {
    asciiFileName,
    utf8FileName,
    encodedFileName: encodeRfc5987(utf8FileName),
  };
}

export function buildEntryMarkdownExport(entry: ExportableEntry): EntryMarkdownExport {
  const title = singleLine(entry.title);
  const description = normalizeDescription(entry.description);
  const metadata: string[] = [
    `- **Тип:** ${TYPE_LABELS[entry.type]}`,
    `- **Статус:** ${STATUS_LABELS[entry.status]}`,
    `- **Автор:** ${singleLine(entry.author.displayName)}`,
  ];

  if (entry.category) {
    metadata.push(`- **Категория:** ${singleLine(entry.category.name)}`);
  }

  const tagNames = entry.tags.map((tag) => singleLine(tag.name)).filter((name) => name.length > 0);

  if (tagNames.length > 0) {
    metadata.push(`- **Теги:** ${tagNames.join(', ')}`);
  }

  const language = entry.language ? singleLine(entry.language) : '';

  if (language) {
    metadata.push(`- **Язык:** ${language}`);
  }

  metadata.push(`- **Создано:** ${formatDate(entry.createdAt)}`);
  metadata.push(`- **Обновлено:** ${formatDate(entry.updatedAt)}`);

  if (entry.publishedAt) {
    metadata.push(`- **Опубликовано:** ${formatDate(entry.publishedAt)}`);
  }

  if (entry.deletedAt) {
    metadata.push(`- **Удалено:** ${formatDate(entry.deletedAt)}`);
  }

  if (entry.restoreUntil) {
    metadata.push(`- **Восстановить до:** ${formatDate(entry.restoreUntil)}`);
  }

  if (entry.isOfficialTemplate) {
    metadata.push('- **Официальный шаблон:** да');
  }

  const sections: string[] = [title ? `# ${title}` : '#'];

  if (description) {
    sections.push(
      description
        .split('\n')
        .map((line) => (line.length > 0 ? `> ${line}` : '>'))
        .join('\n'),
    );
  }

  sections.push(metadata.join('\n'));
  sections.push('---');

  const prefix = sections.join('\n\n');
  const body = entry.bodyMd;
  // The body is copied verbatim; only the final newline is guaranteed.
  const markdown = body.length > 0 ? `${prefix}\n\n${body}` : `${prefix}\n\n`;
  const finalMarkdown = markdown.endsWith('\n') ? markdown : `${markdown}\n`;
  const fileNames = buildFileNames(entry.title, entry.id);

  return {
    markdown: finalMarkdown,
    ...fileNames,
    contentDisposition: `attachment; filename="${fileNames.asciiFileName}"; filename*=UTF-8''${fileNames.encodedFileName}`,
  };
}
