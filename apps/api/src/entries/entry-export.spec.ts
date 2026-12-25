import { describe, expect, it } from 'vitest';

import { buildEntryMarkdownExport, type ExportableEntry } from './entry-export';

const ENTRY_ID = '12345678-aaaa-bbbb-cccc-dddddddddddd';

function makeEntry(overrides: Partial<ExportableEntry> = {}): ExportableEntry {
  return {
    id: ENTRY_ID,
    title: 'Как работает экспорт',
    description: 'Первая строка\nВторая строка',
    type: 'article',
    status: 'published',
    author: { displayName: 'Иван Петров' },
    category: { name: 'Frontend' },
    tags: [{ name: 'react' }, { name: 'typescript' }],
    language: 'typescript',
    createdAt: new Date('2026-12-20T10:00:00.000Z'),
    updatedAt: new Date('2026-12-21T11:30:00.000Z'),
    publishedAt: new Date('2026-12-21T12:00:00.000Z'),
    deletedAt: null,
    restoreUntil: null,
    isOfficialTemplate: false,
    bodyMd: '## Тело\n\n- Привет, мир!\n',
    ...overrides,
  };
}

function expectSafeContentDisposition(contentDisposition: string): void {
  expect(contentDisposition).not.toMatch(/[\r\n]/);
  expect(contentDisposition).not.toMatch(/[^\x20-\x7e]/);
  expect(contentDisposition.match(/"/g)).toHaveLength(2);
}

describe('buildEntryMarkdownExport', () => {
  it('formats a full entry with metadata, multiline blockquote and unchanged body', () => {
    const result = buildEntryMarkdownExport(makeEntry());

    expect(result.markdown).toBe(
      [
        '# Как работает экспорт',
        '',
        '> Первая строка',
        '> Вторая строка',
        '',
        '- **Тип:** Статья',
        '- **Статус:** Опубликована',
        '- **Автор:** Иван Петров',
        '- **Категория:** Frontend',
        '- **Теги:** react, typescript',
        '- **Язык:** typescript',
        '- **Создано:** 2026-12-20T10:00:00.000Z',
        '- **Обновлено:** 2026-12-21T11:30:00.000Z',
        '- **Опубликовано:** 2026-12-21T12:00:00.000Z',
        '',
        '---',
        '',
        '## Тело',
        '',
        '- Привет, мир!',
        '',
      ].join('\n'),
    );
    expect(result.markdown.endsWith('\n')).toBe(true);

    expect(result.asciiFileName).toBe('kak-rabotaet-eksport.md');
    expect(result.utf8FileName).toBe('Как работает экспорт.md');
    expect(decodeURIComponent(result.encodedFileName)).toBe(result.utf8FileName);
    expect(result.encodedFileName).not.toMatch(/[\s"'()*]/);
    expect(result.contentDisposition.startsWith('attachment; filename="')).toBe(true);
    expect(result.contentDisposition).toContain(`filename*=UTF-8''${result.encodedFileName}`);
    expectSafeContentDisposition(result.contentDisposition);
  });

  it('quotes every description line, including empty ones', () => {
    const result = buildEntryMarkdownExport(
      makeEntry({
        description: 'Первая строка\n\nТретья строка',
        bodyMd: 'Тело',
      }),
    );

    expect(result.markdown).toContain('> Первая строка\n>\n> Третья строка\n');
    expect(result.markdown.endsWith('Тело\n')).toBe(true);
  });

  it('omits optional metadata that is absent and handles an empty body', () => {
    const result = buildEntryMarkdownExport(
      makeEntry({
        title: 'Черновик сниппета',
        description: '',
        type: 'snippet',
        status: 'draft',
        category: null,
        tags: [],
        language: null,
        publishedAt: null,
        bodyMd: '',
      }),
    );

    expect(result.markdown).toBe(
      [
        '# Черновик сниппета',
        '',
        '- **Тип:** Фрагмент кода',
        '- **Статус:** Черновик',
        '- **Автор:** Иван Петров',
        '- **Создано:** 2026-12-20T10:00:00.000Z',
        '- **Обновлено:** 2026-12-21T11:30:00.000Z',
        '',
        '---',
        '',
        '',
      ].join('\n'),
    );
    expect(result.markdown).not.toContain('> ');
    expect(result.markdown).not.toContain('**Категория:**');
    expect(result.markdown).not.toContain('**Теги:**');
    expect(result.markdown).not.toContain('**Язык:**');
    expect(result.markdown).not.toContain('**Опубликовано:**');
    expect(result.markdown).not.toContain('**Удалено:**');
    expect(result.markdown).not.toContain('**Восстановить до:**');
    expect(result.markdown).not.toContain('**Официальный шаблон:**');
    expect(result.markdown.endsWith('\n')).toBe(true);
  });

  it('renders status labels and deleted/restore/template metadata', () => {
    const labels: Array<[ExportableEntry['status'], string]> = [
      ['draft', 'Черновик'],
      ['published', 'Опубликована'],
      ['hidden', 'Скрыта'],
      ['deleted', 'Удалена'],
    ];

    for (const [status, label] of labels) {
      const result = buildEntryMarkdownExport(makeEntry({ status }));

      expect(result.markdown).toContain(`- **Статус:** ${label}`);
    }

    const deleted = buildEntryMarkdownExport(
      makeEntry({
        type: 'snippet',
        status: 'deleted',
        isOfficialTemplate: true,
        deletedAt: new Date('2026-12-22T09:00:00.000Z'),
        restoreUntil: new Date('2027-01-21T09:00:00.000Z'),
      }),
    );

    expect(deleted.markdown).toContain('- **Тип:** Фрагмент кода');
    expect(deleted.markdown).toContain('- **Статус:** Удалена');
    expect(deleted.markdown).toContain('- **Опубликовано:** 2026-12-21T12:00:00.000Z');
    expect(deleted.markdown).toContain('- **Удалено:** 2026-12-22T09:00:00.000Z');
    expect(deleted.markdown).toContain('- **Восстановить до:** 2027-01-21T09:00:00.000Z');
    expect(deleted.markdown).toContain('- **Официальный шаблон:** да');
  });

  it('sanitizes newlines in the title and metadata but keeps the body verbatim', () => {
    const body = '## Body\r\n\r\n<script>alert(1)</script>\r\n';
    const result = buildEntryMarkdownExport(
      makeEntry({
        title: 'Строка 1\r\nСтрока 2',
        description: 'Описание\r\nстрока 2',
        author: { displayName: 'Автор\nИнъекция' },
        category: { name: 'Кат\r\nX' },
        tags: [{ name: 'tag\nline' }],
        language: 'ts\r\nx',
        bodyMd: body,
      }),
    );

    expect(result.markdown.startsWith('# Строка 1 Строка 2\n')).toBe(true);
    expect(result.markdown).toContain('> Описание\n> строка 2');
    expect(result.markdown).toContain('- **Автор:** Автор Инъекция');
    expect(result.markdown).toContain('- **Категория:** Кат X');
    expect(result.markdown).toContain('- **Теги:** tag line');
    expect(result.markdown).toContain('- **Язык:** ts x');
    expect(result.markdown.endsWith(`---\n\n${body}`)).toBe(true);
  });

  it('builds safe ASCII and UTF-8 file names from hostile titles', () => {
    const result = buildEntryMarkdownExport(
      makeEntry({
        title: '  "Отчёт/2026"\r\n: тест?  ',
        bodyMd: 'Тело',
      }),
    );

    expect(result.asciiFileName).toBe('otchet-2026-test.md');
    expect(result.utf8FileName).toBe('Отчёт 2026 тест.md');
    expect(result.encodedFileName).toMatch(/^[A-Za-z0-9%._~-]+$/);
    expect(decodeURIComponent(result.encodedFileName)).toBe(result.utf8FileName);
    expect(result.contentDisposition).toMatch(
      /^attachment; filename="otchet-2026-test\.md"; filename\*=UTF-8''[A-Za-z0-9%._~-]+$/,
    );
    expectSafeContentDisposition(result.contentDisposition);
    expect(result.markdown.startsWith('# "Отчёт/2026" : тест?\n')).toBe(true);
  });

  it('falls back to entry-<short-id>.md when the title has no usable file name', () => {
    const result = buildEntryMarkdownExport(
      makeEntry({
        title: '///\r\n""',
        bodyMd: 'Тело',
      }),
    );

    expect(result.asciiFileName).toBe('entry-12345678.md');
    expect(result.utf8FileName).toBe('entry-12345678.md');
    expect(result.encodedFileName).toBe('entry-12345678.md');
    expect(result.contentDisposition).toBe(
      'attachment; filename="entry-12345678.md"; filename*=UTF-8\'\'entry-12345678.md',
    );
  });

  it('truncates long UTF-8 file names without splitting surrogate pairs', () => {
    const title = `${'a'.repeat(99)}🌍b`;
    const result = buildEntryMarkdownExport(makeEntry({ title, bodyMd: 'Тело' }));

    expect(result.utf8FileName).toBe(`${'a'.repeat(99)}🌍.md`);
    expect(decodeURIComponent(result.encodedFileName)).toBe(result.utf8FileName);
    expectSafeContentDisposition(result.contentDisposition);
  });

  it('preserves UTF-8 titles and bodies', () => {
    const title = 'Привет, мир 🌍';
    const body = 'Тело: привет 🌍\n';
    const result = buildEntryMarkdownExport(makeEntry({ title, bodyMd: body }));

    expect(result.markdown).toContain(`# ${title}\n`);
    expect(result.markdown.endsWith(body)).toBe(true);
    expect(result.utf8FileName).toBe(`${title}.md`);
    expect(decodeURIComponent(result.encodedFileName)).toBe(`${title}.md`);
    expect(result.encodedFileName).toContain('%F0%9F%8C%8D');
    expect(Buffer.from(result.markdown, 'utf8').toString('utf8')).toBe(result.markdown);
    expectSafeContentDisposition(result.contentDisposition);
  });
});
