import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  defaultMarkdownFileName,
  parseContentDispositionFileName,
  sanitizeDownloadFileName,
  triggerBlobDownload,
} from './entry-export';

const fallback = 'entry-fallback.md';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('defaultMarkdownFileName', () => {
  it('builds entry-<id>.md for a normal identifier', () => {
    const id = '123e4567-e89b-12d3-a456-426614174000';

    expect(defaultMarkdownFileName(id)).toBe(`entry-${id}.md`);
  });

  it('sanitizes unsafe identifiers and handles an empty id', () => {
    expect(defaultMarkdownFileName('../bad/id')).toBe('entry-bad-id.md');
    expect(defaultMarkdownFileName('  ')).toBe('entry-unknown.md');
  });
});

describe('sanitizeDownloadFileName', () => {
  it('keeps normal Cyrillic and Latin file names', () => {
    expect(sanitizeDownloadFileName('Запись — тест.md')).toBe('Запись — тест.md');
    expect(sanitizeDownloadFileName('entry-1.md')).toBe('entry-1.md');
  });

  it('strips path components and dangerous characters', () => {
    expect(sanitizeDownloadFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeDownloadFileName('C:\\temp\\file.md')).toBe('file.md');
    expect(sanitizeDownloadFileName('a:b?.md')).toBe('a_b_.md');
    expect(sanitizeDownloadFileName('file\u0000name.md')).toBe('filename.md');
  });

  it('rejects empty, dot-only and trailing-dot values', () => {
    expect(sanitizeDownloadFileName('')).toBeNull();
    expect(sanitizeDownloadFileName('...')).toBeNull();
    expect(sanitizeDownloadFileName('..')).toBeNull();
    expect(sanitizeDownloadFileName('file...')).toBe('file');
  });
});

describe('parseContentDispositionFileName', () => {
  it('uses the fallback when the header is missing or has no filename', () => {
    expect(parseContentDispositionFileName(null, fallback)).toBe(fallback);
    expect(parseContentDispositionFileName(undefined, fallback)).toBe(fallback);
    expect(parseContentDispositionFileName('', fallback)).toBe(fallback);
    expect(parseContentDispositionFileName('attachment', fallback)).toBe(fallback);
  });

  it('parses quoted and unquoted filename parameters', () => {
    expect(parseContentDispositionFileName('attachment; filename="report.md"', fallback)).toBe(
      'report.md',
    );
    expect(parseContentDispositionFileName('attachment; filename=report.md', fallback)).toBe(
      'report.md',
    );
    expect(
      parseContentDispositionFileName('attachment; filename="my; report.md"; size=10', fallback),
    ).toBe('my; report.md');
    expect(parseContentDispositionFileName('attachment; filename="my\\"file.md"', fallback)).toBe(
      'my_file.md',
    );
  });

  it('prefers UTF-8 filename* over the regular filename', () => {
    const encoded = encodeURIComponent('Запись — тест.md');
    const header = `attachment; filename="fallback.md"; filename*=UTF-8''${encoded}`;

    expect(parseContentDispositionFileName(header, fallback)).toBe('Запись — тест.md');
    expect(
      parseContentDispositionFileName(
        `attachment; FILENAME*=utf-8'en'${encoded}; filename="fallback.md"`,
        fallback,
      ),
    ).toBe('Запись — тест.md');
    expect(
      parseContentDispositionFileName(`attachment; filename*="UTF-8''${encoded}"`, fallback),
    ).toBe('Запись — тест.md');
  });

  it('falls back safely when filename* is malformed or uses another charset', () => {
    expect(
      parseContentDispositionFileName(
        'attachment; filename*=UTF-8\'\'%E0%A4%A; filename="plain.md"',
        fallback,
      ),
    ).toBe('plain.md');
    expect(
      parseContentDispositionFileName(
        'attachment; filename*=ISO-8859-1\'\'%E2%82%AC.md; filename="plain.md"',
        fallback,
      ),
    ).toBe('plain.md');
    expect(parseContentDispositionFileName("attachment; filename*=UTF-8''%ZZ", fallback)).toBe(
      fallback,
    );
  });

  it('falls back for malformed quoted values and empty names', () => {
    expect(parseContentDispositionFileName('attachment; filename="unterminated.md', fallback)).toBe(
      fallback,
    );
    expect(parseContentDispositionFileName('attachment; filename=""', fallback)).toBe(fallback);
    expect(parseContentDispositionFileName('attachment; filename="  "', fallback)).toBe(fallback);
  });

  it('sanitizes path traversal supplied in either filename form', () => {
    expect(
      parseContentDispositionFileName('attachment; filename="../../etc/passwd"', fallback),
    ).toBe('passwd');
    expect(
      parseContentDispositionFileName("attachment; filename*=UTF-8''..%2F..%2Fsecret.md", fallback),
    ).toBe('secret.md');
  });
});

describe('triggerBlobDownload', () => {
  it('clicks a hidden download link and revokes the object URL', () => {
    const link = {
      href: '',
      download: '',
      rel: '',
      style: {} as Record<string, string>,
      click: vi.fn(),
    };
    const appendChild = vi.fn();
    const removeChild = vi.fn();
    const createElement = vi.fn().mockReturnValue(link);
    vi.stubGlobal('document', {
      createElement,
      body: { appendChild, removeChild },
    });
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:entry');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const blob = new Blob(['# Запись'], { type: 'text/markdown' });

    triggerBlobDownload(blob, 'Запись.md');

    expect(createElement).toHaveBeenCalledWith('a');
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(link.href).toBe('blob:entry');
    expect(link.download).toBe('Запись.md');
    expect(link.rel).toBe('noopener');
    expect(link.style.display).toBe('none');
    expect(appendChild).toHaveBeenCalledWith(link);
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(removeChild).toHaveBeenCalledWith(link);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:entry');
  });

  it('does nothing without a DOM', () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL');
    vi.stubGlobal('document', undefined);

    expect(() => triggerBlobDownload(new Blob(['x']), 'entry.md')).not.toThrow();
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
