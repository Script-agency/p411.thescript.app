import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_FILE_POLICY,
  sanitizeFileName,
  validateUploadedFile,
  type FilePolicy,
} from './file-policy';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function uploadFile(
  buffer: Buffer,
  overrides: Partial<Express.Multer.File> = {},
): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: 'photo.png',
    encoding: '7bit',
    mimetype: 'image/png',
    size: buffer.length,
    buffer,
    destination: '',
    filename: '',
    path: '',
    stream: null,
    ...overrides,
  } as Express.Multer.File & { stream: null };
}

function responseCode(error: unknown): unknown {
  if (
    error instanceof BadRequestException ||
    error instanceof UnsupportedMediaTypeException ||
    error instanceof PayloadTooLargeException
  ) {
    const response = error.getResponse();
    return typeof response === 'object' && response !== null && 'code' in response
      ? (response as { code?: unknown }).code
      : undefined;
  }

  return undefined;
}

describe('file policy validation', () => {
  it('accepts a real PNG, strips path traversal and computes a checksum', () => {
    const buffer = Buffer.concat([PNG_SIGNATURE, Buffer.from('image-data')]);
    const validated = validateUploadedFile(
      uploadFile(buffer, { originalname: '../../photo.png' }),
      DEFAULT_FILE_POLICY,
    );

    expect(validated).toMatchObject({
      fileName: 'photo.png',
      extension: '.png',
      kind: 'image',
      mimeType: 'image/png',
      sizeBytes: buffer.length,
    });
    expect(validated.checksum).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects extension, MIME and signature mismatches', () => {
    const png = Buffer.concat([PNG_SIGNATURE, Buffer.from('image-data')]);

    expect(() =>
      validateUploadedFile(
        uploadFile(Buffer.from('text'), { originalname: 'file.exe', mimetype: 'text/plain' }),
        DEFAULT_FILE_POLICY,
      ),
    ).toThrow(UnsupportedMediaTypeException);

    try {
      validateUploadedFile(
        uploadFile(png, { originalname: 'photo.png', mimetype: 'text/plain' }),
        DEFAULT_FILE_POLICY,
      );
      throw new Error('Expected MIME mismatch');
    } catch (error) {
      expect(responseCode(error)).toBe('FILE_MIME_NOT_ALLOWED');
    }

    try {
      validateUploadedFile(
        uploadFile(Buffer.from('not a png'), {
          originalname: 'photo.png',
          mimetype: 'image/png',
        }),
        DEFAULT_FILE_POLICY,
      );
      throw new Error('Expected signature mismatch');
    } catch (error) {
      expect(responseCode(error)).toBe('FILE_SIGNATURE_MISMATCH');
    }
  });

  it('enforces the configured size limit', () => {
    const policy: FilePolicy = { ...DEFAULT_FILE_POLICY, maxFileSizeBytes: 4 };

    try {
      validateUploadedFile(uploadFile(PNG_SIGNATURE), policy);
      throw new Error('Expected size limit failure');
    } catch (error) {
      expect(responseCode(error)).toBe('FILE_TOO_LARGE');
    }
  });

  it('sanitizes control characters in names', () => {
    expect(sanitizeFileName('folder/bad\u0000name.txt')).toBe('badname.txt');
  });
});
