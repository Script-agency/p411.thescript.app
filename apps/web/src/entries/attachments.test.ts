import { describe, expect, it } from 'vitest';

import { ApiError } from '../api';
import { attachmentErrorMessage, formatFileSize } from './attachments';

describe('attachment helpers', () => {
  it('formats file sizes', () => {
    expect(formatFileSize(512)).toBe('512 Б');
    expect(formatFileSize(1536)).toBe('1.5 КБ');
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 МБ');
  });

  it('returns understandable upload errors', () => {
    expect(
      attachmentErrorMessage(new ApiError(400, 'FILE_TOO_LARGE', 'too large'), 'archive.zip'),
    ).toContain('превышен допустимый размер');

    expect(attachmentErrorMessage(new ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'bad'))).toContain(
      'тип файла не поддерживается',
    );

    expect(attachmentErrorMessage(new ApiError(403, 'ENTRY_FORBIDDEN', 'forbidden'))).toContain(
      'Нет прав',
    );
  });
});
