import { PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import type { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { access, readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';

import type { Database } from '../auth/auth.types';
import type { Env } from '../config/env.schema';
import type { Entry } from '../database/schema';
import type { QueueProducerService } from '../queue/queue-producer.service';
import { AttachmentsService } from './attachments.service';
import { DEFAULT_FILE_POLICY } from './file-policy';
import type { FilePolicyService } from './file-policy.service';
import { createTempUploadStorage } from './temp-upload.storage';

const PNG_BODY = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('streamed-png-body'),
]);

function selectResult(rows: unknown[]) {
  return {
    from: () => ({
      where: () => ({
        limit: async () => rows,
      }),
    }),
  };
}

async function createTempFile(): Promise<Express.Multer.File> {
  const storage = createTempUploadStorage();
  const file = {
    fieldname: 'file',
    originalname: 'photo.png',
    encoding: '7bit',
    mimetype: 'image/png',
    stream: Readable.from([PNG_BODY]),
  } as Express.Multer.File;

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

  return file;
}

describe('AttachmentsService streaming upload', () => {
  it('streams a temp file to S3 and removes the temp file afterwards', async () => {
    const file = await createTempFile();
    const entryId = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';
    const actor = { id: '11111111-1111-4111-8111-111111111111', globalRole: 'user' as const };
    const entry = {
      id: entryId,
      authorId: actor.id,
      roomId: null,
      status: 'draft',
      deletedAt: null,
      deletedFromStatus: null,
    } as Entry;
    let storedBody: Buffer | undefined;
    let bodyWasStream = false;
    const s3 = {
      send: vi.fn(async (command: unknown) => {
        if (command instanceof PutObjectCommand) {
          bodyWasStream = !Buffer.isBuffer(command.input.Body);
          const chunks: Buffer[] = [];

          for await (const chunk of command.input.Body as AsyncIterable<Uint8Array>) {
            chunks.push(Buffer.from(chunk));
          }

          storedBody = Buffer.concat(chunks);
        }

        return {};
      }),
    };
    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce(selectResult([entry]))
        .mockReturnValueOnce(selectResult([])),
      insert: vi.fn(() => ({
        values: (values: Record<string, unknown>) => ({
          returning: async () => [{ ...values, createdAt: new Date() }],
        }),
      })),
    };
    const queue = {
      enqueueSystemJob: vi.fn(async () => ({ id: 'job-1' })),
    };
    const service = new AttachmentsService(
      db as unknown as Database,
      s3 as unknown as S3Client,
      {
        get: (key: string) => (key === 'S3_BUCKET' ? 'authority' : undefined),
      } as unknown as ConfigService<Env, true>,
      { getPolicy: async () => DEFAULT_FILE_POLICY } as unknown as FilePolicyService,
      queue as unknown as QueueProducerService,
    );

    const response = await service.upload(actor, entryId, file, 'idempotency-key-1');

    expect(response).toMatchObject({
      entryId,
      fileName: 'photo.png',
      sizeBytes: PNG_BODY.length,
    });
    expect(bodyWasStream).toBe(true);
    expect(storedBody).toEqual(PNG_BODY);
    expect(await readFile(file.path).catch(() => null)).toBeNull();
    await expect(access(file.path)).rejects.toThrow();
  });
});
