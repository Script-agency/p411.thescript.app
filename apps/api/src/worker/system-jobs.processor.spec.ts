import type { ConfigService } from '@nestjs/config';
import type { S3Client } from '@aws-sdk/client-s3';
import type { Job } from 'bullmq';
import type { PinoLogger } from 'nestjs-pino';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';

import type { Database } from '../auth/auth.types';
import type { Env } from '../config/env.schema';
import type { ClamAvService } from '../files/clamav.service';
import type { OutboxService } from '../outbox/outbox.service';
import { SYSTEM_JOB_NAMES, SYSTEM_QUEUE } from '../queue/queue.constants';
import type { DeadLetterService } from './dead-letter.service';
import { SystemJobsProcessor } from './system-jobs.processor';

describe('SystemJobsProcessor attachment scans', () => {
  it('streams S3 body directly to ClamAV without buffering it', async () => {
    const attachment = {
      id: 'attachment-1',
      entryId: 'entry-1',
      storageKey: 'attachments/entry-1/attachment-1.png',
      scanStatus: 'pending',
    };
    const body = Readable.from([Buffer.from('safe-content')]);
    const s3 = {
      send: vi.fn(async () => ({ Body: body })),
    };
    const clamav = {
      scanStream: vi.fn(async () => 'clean'),
      scanBuffer: vi.fn(async () => 'clean'),
    };
    const updates: unknown[] = [];
    const outbox = {
      publish: vi.fn(async () => undefined),
    };
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [attachment],
          }),
        }),
      }),
      transaction: async (callback: (transaction: unknown) => Promise<unknown>) =>
        callback({
          update: () => ({
            set: (values: unknown) => ({
              where: async () => {
                updates.push(values);
              },
            }),
          }),
        }),
    };
    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const processor = new SystemJobsProcessor(
      logger as unknown as PinoLogger,
      { handleFailure: vi.fn() } as unknown as DeadLetterService,
      db as unknown as Database,
      s3 as unknown as S3Client,
      {
        get: (key: string) => (key === 'S3_BUCKET' ? 'authority' : undefined),
      } as unknown as ConfigService<Env, true>,
      clamav as unknown as ClamAvService,
      outbox as unknown as OutboxService,
    );
    const job = {
      id: 'job-1',
      name: SYSTEM_JOB_NAMES.ATTACHMENT_SCAN,
      data: {
        attachmentId: attachment.id,
        storageKey: attachment.storageKey,
      },
      attemptsMade: 0,
    } as Job;

    const result = await processor.process(job);

    expect(result).toEqual({ attachmentId: attachment.id, scanStatus: 'clean' });
    expect(clamav.scanStream).toHaveBeenCalledTimes(1);
    expect(clamav.scanStream).toHaveBeenCalledWith(body);
    expect(clamav.scanBuffer).not.toHaveBeenCalled();
    expect(updates).toEqual([{ scanStatus: 'clean' }]);
    expect(outbox.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        eventType: 'attachment.scanned',
        aggregateId: attachment.id,
        payload: expect.objectContaining({ scanStatus: 'clean' }),
      }),
    );
    expect(logger.error).not.toHaveBeenCalled();
    expect(SYSTEM_QUEUE).toContain('system');
  });
});
