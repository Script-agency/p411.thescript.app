import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

export type FileKind = 'image' | 'file' | 'archive';

export type FileSignature =
  'png' | 'jpeg' | 'gif' | 'webp' | 'pdf' | 'zip' | '7z' | 'rar' | 'tar' | 'gzip' | 'text';

export type FileRule = {
  extension: string;
  kind: FileKind;
  signature: FileSignature;
  mimeTypes: string[];
};

export type FilePolicy = {
  allowedExtensions: string[];
  maxFileSizeBytes: number;
  maxArchiveSizeBytes: number;
};

export type ValidatedUpload = {
  fileName: string;
  extension: string;
  kind: FileKind;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
};

export const DEFAULT_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
export const DEFAULT_MAX_ARCHIVE_SIZE_BYTES = 100 * 1024 * 1024;

export const FILE_RULES: FileRule[] = [
  { extension: '.png', kind: 'image', signature: 'png', mimeTypes: ['image/png'] },
  { extension: '.jpg', kind: 'image', signature: 'jpeg', mimeTypes: ['image/jpeg'] },
  { extension: '.jpeg', kind: 'image', signature: 'jpeg', mimeTypes: ['image/jpeg'] },
  { extension: '.gif', kind: 'image', signature: 'gif', mimeTypes: ['image/gif'] },
  { extension: '.webp', kind: 'image', signature: 'webp', mimeTypes: ['image/webp'] },
  { extension: '.pdf', kind: 'file', signature: 'pdf', mimeTypes: ['application/pdf'] },
  {
    extension: '.txt',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/plain'],
  },
  {
    extension: '.md',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/markdown', 'text/plain'],
  },
  {
    extension: '.csv',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/csv', 'text/plain'],
  },
  {
    extension: '.json',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['application/json', 'text/plain'],
  },
  {
    extension: '.yaml',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['application/x-yaml', 'text/yaml', 'text/plain'],
  },
  {
    extension: '.yml',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['application/x-yaml', 'text/yaml', 'text/plain'],
  },
  {
    extension: '.xml',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['application/xml', 'text/xml', 'text/plain'],
  },
  {
    extension: '.html',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/html', 'text/plain'],
  },
  {
    extension: '.htm',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/html', 'text/plain'],
  },
  {
    extension: '.svg',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['image/svg+xml', 'text/plain'],
  },
  { extension: '.css', kind: 'file', signature: 'text', mimeTypes: ['text/css', 'text/plain'] },
  {
    extension: '.js',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['application/javascript', 'text/javascript', 'text/plain'],
  },
  {
    extension: '.jsx',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['application/javascript', 'text/javascript', 'text/plain'],
  },
  {
    extension: '.ts',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/plain', 'application/typescript', 'text/x-typescript'],
  },
  {
    extension: '.tsx',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/plain', 'application/typescript', 'text/x-typescript'],
  },
  { extension: '.py', kind: 'file', signature: 'text', mimeTypes: ['text/plain', 'text/x-python'] },
  { extension: '.java', kind: 'file', signature: 'text', mimeTypes: ['text/plain', 'text/x-java'] },
  { extension: '.cs', kind: 'file', signature: 'text', mimeTypes: ['text/plain', 'text/x-csharp'] },
  { extension: '.cpp', kind: 'file', signature: 'text', mimeTypes: ['text/plain', 'text/x-c++'] },
  { extension: '.c', kind: 'file', signature: 'text', mimeTypes: ['text/plain', 'text/x-c'] },
  { extension: '.h', kind: 'file', signature: 'text', mimeTypes: ['text/plain', 'text/x-c'] },
  { extension: '.go', kind: 'file', signature: 'text', mimeTypes: ['text/plain', 'text/x-go'] },
  {
    extension: '.php',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/plain', 'application/x-httpd-php'],
  },
  { extension: '.rb', kind: 'file', signature: 'text', mimeTypes: ['text/plain', 'text/x-ruby'] },
  {
    extension: '.rs',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/plain', 'text/x-rust'],
  },
  {
    extension: '.kt',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/plain', 'text/x-kotlin'],
  },
  {
    extension: '.swift',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/plain', 'text/x-swift'],
  },
  {
    extension: '.sql',
    kind: 'file',
    signature: 'text',
    mimeTypes: ['text/plain', 'application/sql'],
  },
  { extension: '.zip', kind: 'archive', signature: 'zip', mimeTypes: ['application/zip'] },
  {
    extension: '.7z',
    kind: 'archive',
    signature: '7z',
    mimeTypes: ['application/x-7z-compressed'],
  },
  {
    extension: '.rar',
    kind: 'archive',
    signature: 'rar',
    mimeTypes: ['application/vnd.rar', 'application/x-rar-compressed'],
  },
  {
    extension: '.tar',
    kind: 'archive',
    signature: 'tar',
    mimeTypes: ['application/x-tar'],
  },
  {
    extension: '.gz',
    kind: 'archive',
    signature: 'gzip',
    mimeTypes: ['application/gzip', 'application/x-gzip'],
  },
  {
    extension: '.tgz',
    kind: 'archive',
    signature: 'gzip',
    mimeTypes: ['application/gzip', 'application/x-gzip'],
  },
];

export const DEFAULT_FILE_POLICY: FilePolicy = {
  allowedExtensions: FILE_RULES.map((rule) => rule.extension),
  maxFileSizeBytes: DEFAULT_MAX_FILE_SIZE_BYTES,
  maxArchiveSizeBytes: DEFAULT_MAX_ARCHIVE_SIZE_BYTES,
};

export function sanitizeFileName(originalName: string): string {
  const baseName = originalName.replace(/\\/g, '/').split('/').pop() ?? '';

  return [...baseName]
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .trim()
    .slice(0, 255);
}

export function getFileExtension(fileName: string): string | null {
  const lastDot = fileName.lastIndexOf('.');

  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return null;
  }

  return fileName.slice(lastDot).toLowerCase();
}

function isTextBuffer(buffer: Buffer): boolean {
  if (buffer.includes(0)) {
    return false;
  }

  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

function matchesSignature(buffer: Buffer, signature: FileSignature): boolean {
  switch (signature) {
    case 'png':
      return buffer
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'jpeg':
      return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'gif':
      return (
        buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
        buffer.subarray(0, 6).toString('ascii') === 'GIF89a'
      );
    case 'webp':
      return (
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'zip':
      return (
        buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) ||
        buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x05, 0x06])) ||
        buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x07, 0x08]))
      );
    case '7z':
      return buffer.subarray(0, 6).equals(Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]));
    case 'rar':
      return buffer.subarray(0, 6).toString('latin1') === 'Rar!\x1a\x07';
    case 'tar':
      return buffer.length >= 262 && buffer.subarray(257, 262).toString('ascii') === 'ustar';
    case 'gzip':
      return buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;
    case 'text':
      return isTextBuffer(buffer);
    default:
      return false;
  }
}

function unsupportedFileType(): UnsupportedMediaTypeException {
  return new UnsupportedMediaTypeException({
    code: 'UNSUPPORTED_FILE_TYPE',
    detail: 'File extension is not allowed',
  });
}

type InspectedFile = {
  sizeBytes: number;
  checksum: string;
  signatureMatches: boolean;
};

function inspectBufferContent(buffer: Buffer, signature: FileSignature): InspectedFile {
  return {
    sizeBytes: buffer.length,
    checksum: createHash('sha256').update(buffer).digest('hex'),
    signatureMatches: matchesSignature(buffer, signature),
  };
}

async function inspectFileContent(path: string, signature: FileSignature): Promise<InspectedFile> {
  const hash = createHash('sha256');
  const header = Buffer.alloc(262);
  let headerLength = 0;
  let sizeBytes = 0;
  let textHasNul = false;
  let textValid = true;
  const decoder = signature === 'text' ? new TextDecoder('utf-8', { fatal: true }) : null;

  for await (const rawChunk of createReadStream(path)) {
    const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);

    sizeBytes += chunk.length;
    hash.update(chunk);

    if (headerLength < header.length) {
      const copyLength = Math.min(chunk.length, header.length - headerLength);
      chunk.copy(header, headerLength, 0, copyLength);
      headerLength += copyLength;
    }

    if (decoder) {
      if (chunk.includes(0)) {
        textHasNul = true;
      }

      if (!textHasNul) {
        try {
          decoder.decode(chunk, { stream: true });
        } catch {
          textValid = false;
        }
      }
    }
  }

  if (decoder && textValid && !textHasNul) {
    try {
      decoder.decode();
    } catch {
      textValid = false;
    }
  }

  const headerBuffer = header.subarray(0, headerLength);

  return {
    sizeBytes,
    checksum: hash.digest('hex'),
    signatureMatches:
      signature === 'text' ? !textHasNul && textValid : matchesSignature(headerBuffer, signature),
  };
}

export async function validateUploadedFile(
  file: Express.Multer.File | undefined,
  policy: FilePolicy,
): Promise<ValidatedUpload> {
  if (!file || file.size <= 0 || (!file.buffer && !file.path)) {
    throw new BadRequestException({
      code: 'FILE_REQUIRED',
      detail: 'File is required',
    });
  }

  const fileName = sanitizeFileName(file.originalname);

  if (!fileName) {
    throw new BadRequestException({
      code: 'INVALID_FILE_NAME',
      detail: 'File name is required',
    });
  }

  const extension = getFileExtension(fileName);
  const rule = extension ? FILE_RULES.find((item) => item.extension === extension) : undefined;

  if (!extension || !rule || !policy.allowedExtensions.includes(extension)) {
    throw unsupportedFileType();
  }

  const limit = rule.kind === 'archive' ? policy.maxArchiveSizeBytes : policy.maxFileSizeBytes;

  if (file.size > limit) {
    throw new PayloadTooLargeException({
      code: 'FILE_TOO_LARGE',
      detail: `File exceeds the ${Math.floor(limit / (1024 * 1024))} MB limit`,
    });
  }

  const mimeType = (file.mimetype || 'application/octet-stream').toLowerCase();

  if (mimeType !== 'application/octet-stream' && !rule.mimeTypes.includes(mimeType)) {
    throw new UnsupportedMediaTypeException({
      code: 'FILE_MIME_NOT_ALLOWED',
      detail: 'File MIME type does not match its extension',
    });
  }

  const inspected = file.path
    ? await inspectFileContent(file.path, rule.signature)
    : inspectBufferContent(file.buffer, rule.signature);

  if (inspected.sizeBytes <= 0) {
    throw new BadRequestException({
      code: 'FILE_REQUIRED',
      detail: 'File is required',
    });
  }

  if (inspected.sizeBytes > limit) {
    throw new PayloadTooLargeException({
      code: 'FILE_TOO_LARGE',
      detail: `File exceeds the ${Math.floor(limit / (1024 * 1024))} MB limit`,
    });
  }

  if (!inspected.signatureMatches) {
    throw new BadRequestException({
      code: 'FILE_SIGNATURE_MISMATCH',
      detail: 'File content does not match its extension',
    });
  }

  return {
    fileName,
    extension,
    kind: rule.kind,
    mimeType,
    sizeBytes: inspected.sizeBytes,
    checksum: inspected.checksum,
  };
}
