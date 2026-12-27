import type { Request } from 'express';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
