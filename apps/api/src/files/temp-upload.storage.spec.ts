import type { Request } from 'express';
import { access, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';

import { createTempUploadStorage, removeTempUpload } from './temp-upload.storage';

function uploadFile(stream: Readable): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: 'photo.png',
    encoding: '7bit',
    mimetype: 'image/png',
    stream,
  } as Express.Multer.File;
}

describe('temp upload storage', () => {
  it('streams the upload to a temp file and removes it after use', async () => {
    const storage = createTempUploadStorage();
    const content = Buffer.from('streamed-upload-content');
    const file = uploadFile(Readable.from([content.subarray(0, 7), content.subarray(7)]));

    await new Promise<void>((resolve, reject) => {
      storage._handleFile({} as Request, file, (error, info) => {
        if (error) {
          reject(error);
          return;
        }

        Object.assign(file, info);
        resolve();
      });
    });

    expect(file.path).toContain('authority-uploads');
    expect(file.size).toBe(content.length);
    expect(await readFile(file.path)).toEqual(content);

    await removeTempUpload(file);
    await expect(access(file.path)).rejects.toThrow();
  });

  it('writes chunks to disk before the upload stream finishes (no full buffering)', async () => {
    const storage = createTempUploadStorage();
    const firstChunk = Buffer.from('first-chunk');
    const secondChunk = Buffer.from('-second-chunk');
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let emittedFirst = false;
    const source = new Readable({
      read() {
        if (!emittedFirst) {
          emittedFirst = true;
          this.push(firstChunk);
          void gate.then(() => {
            this.push(secondChunk);
            this.push(null);
          });
        }
      },
    });
    const file = uploadFile(source);
    const completed = new Promise<void>((resolve, reject) => {
      storage._handleFile({} as Request, file, (error, info) => {
        if (error) {
          reject(error);
          return;
        }

        Object.assign(file, info);
        resolve();
      });
    });

    try {
      const deadline = Date.now() + 2000;
      let writtenSize = 0;

      while (Date.now() < deadline) {
        try {
          writtenSize = (await stat(file.path)).size;
        } catch {
          writtenSize = 0;
        }

        if (writtenSize === firstChunk.length) {
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      expect(writtenSize).toBe(firstChunk.length);
      release?.();
      await completed;
      expect(await readFile(file.path)).toEqual(Buffer.concat([firstChunk, secondChunk]));
    } finally {
      release?.();
      await completed.catch(() => undefined);
      await removeTempUpload(file);
    }
  });

  it('never removes files outside the temp upload directory', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'authority-outside-'));
    const path = join(directory, 'keep.txt');

    try {
      await writeFile(path, 'keep');
      await removeTempUpload({ path } as Express.Multer.File);
      await expect(access(path)).resolves.toBeUndefined();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
