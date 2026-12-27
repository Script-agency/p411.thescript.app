import { randomBytes } from 'node:crypto';
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';

import type { StorageEngine } from 'multer';

const TEMP_UPLOAD_DIR = join(tmpdir(), 'authority-uploads');
const openStreams = new WeakMap<Express.Multer.File, WriteStream>();

mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });

function isTempUploadPath(path: string): boolean {
  const relativePath = relative(TEMP_UPLOAD_DIR, path);
  return Boolean(relativePath) && !relativePath.startsWith('..') && !isAbsolute(relativePath);
}

export function createTempUploadStorage(): StorageEngine {
  return {
    _handleFile(_request, file, callback) {
      if (file.stream.destroyed) {
        callback(new Error('Upload stream was destroyed'));
        return;
      }

      const filename = `${randomBytes(16).toString('hex')}.upload`;
      const destination = TEMP_UPLOAD_DIR;
      const path = join(destination, filename);
      const outStream = createWriteStream(path);

      file.path = path;
      file.destination = destination;
      file.filename = filename;
      openStreams.set(file, outStream);
      outStream.once('close', () => {
        openStreams.delete(file);
      });

      pipeline(file.stream, outStream)
        .then(() => {
          callback(null, {
            destination,
            filename,
            path,
            size: outStream.bytesWritten,
          });
        })
        .catch((error: unknown) => {
          callback(error);
        });
    },

    _removeFile(_request, file, callback) {
      const path = file.path;
      const finish = () => {
        if (!path) {
          callback(null);
          return;
        }

        unlink(path).then(
          () => callback(null),
          (error: NodeJS.ErrnoException) => {
            callback(error.code === 'ENOENT' ? null : error);
          },
        );
      };
      const outStream = openStreams.get(file);

      if (outStream && !outStream.closed) {
        const onReleased = () => {
          outStream.removeListener('close', onReleased);
          outStream.removeListener('error', onReleased);
          finish();
        };

        outStream.once('close', onReleased);
        outStream.once('error', onReleased);
        outStream.destroy();
        return;
      }

      finish();
    },
  };
}

export async function removeTempUpload(file: Express.Multer.File | undefined): Promise<void> {
  const path = file?.path;

  if (!path || !isTempUploadPath(path)) {
    return;
  }

  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
}
