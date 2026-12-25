import { randomUUID } from 'node:crypto';

import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { Queue, type Job } from 'bullmq';
import { inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PinoLogger } from 'nestjs-pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { mailDeliveries, type DatabaseSchema } from '../src/database/schema';
import { DRIZZLE } from '../src/infrastructure/infrastructure.tokens';
import { MailDeliveryLogService } from '../src/mail/mail-delivery-log.service';
import { MAIL_PROVIDER, type MailProvider, type MailSendResult } from '../src/mail/mail.provider';
import { MailTokenCipher } from '../src/mail/mail-token.cipher';
import type { MailDeliveryStatus } from '../src/mail/mail.types';
import { QueueProducerService } from '../src/queue/queue-producer.service';
import {
  DEAD_LETTER_QUEUE,
  MAIL_JOB_NAMES,
  MAIL_QUEUE,
  createDeadLetterJobId,
  type DeadLetterJobData,
  type MailJobData,
} from '../src/queue/queue.constants';
import { WorkerModule } from '../src/worker/worker.module';

const runRedisTests = process.env.RUN_REDIS_TESTS === '1' && Boolean(process.env.REDIS_URL);
const WEB_ORIGIN = process.env.WEB_ORIGIN ?? 'http://localhost:5173';

const connection = {
  url: process.env.REDIS_URL ?? 'redis://localhost:6379',
  maxRetriesPerRequest: null,
};

const fakeProvider = {
  send: vi.fn<(message: unknown) => Promise<MailSendResult>>(),
};

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(
  action: () => Promise<T>,
  predicate: (value: T) => boolean,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const value = await action();

    if (predicate(value)) {
      return value;
    }

    await sleep(50);
  }

  throw new Error('Condition was not reached before timeout');
}

describe.skipIf(!runRedisTests)('Mail queue integration', () => {
  let app: INestApplication;
  let db: NodePgDatabase<DatabaseSchema>;
  let mailQueue: Queue<MailJobData>;
  let deadLetterQueue: Queue<DeadLetterJobData>;
  let deliveries: MailDeliveryLogService;
  let cipher: MailTokenCipher;
  const createdDeliveryIds: string[] = [];

  beforeAll(async () => {
    mailQueue = new Queue<MailJobData>(MAIL_QUEUE, { connection });
    deadLetterQueue = new Queue<DeadLetterJobData>(DEAD_LETTER_QUEUE, { connection });
    await mailQueue.obliterate({ force: true });

    const moduleRef = await Test.createTestingModule({
      imports: [WorkerModule],
    })
      .overrideProvider(MAIL_PROVIDER)
      .useValue(fakeProvider as unknown as MailProvider)
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    await app.init();

    db = app.get(DRIZZLE);
    deliveries = app.get(MailDeliveryLogService);
    cipher = app.get(MailTokenCipher);
  });

  afterAll(async () => {
    // Delete DB rows before closing the Nest context, because shutdown ends
    // the shared PostgreSQL pool.
    if (createdDeliveryIds.length > 0 && db) {
      await db.delete(mailDeliveries).where(inArray(mailDeliveries.id, createdDeliveryIds));
    }

    await app?.close();

    for (const deliveryId of createdDeliveryIds) {
      await deadLetterQueue?.remove(createDeadLetterJobId(deliveryId)).catch(() => undefined);
      await mailQueue?.remove(deliveryId).catch(() => undefined);
    }

    await mailQueue?.obliterate({ force: true });
    await mailQueue?.close();
    await deadLetterQueue?.close();
  });

  beforeEach(() => {
    fakeProvider.send.mockReset();
  });

  async function createDelivery(
    type: MailJobData['type'],
    recipient: string,
    rawToken: string,
  ): Promise<{ deliveryId: string; ciphertext: string }> {
    const delivery = await deliveries.createQueued({ type, recipient });
    createdDeliveryIds.push(delivery.id);

    return { deliveryId: delivery.id, ciphertext: cipher.encrypt(rawToken) };
  }

  function enqueueMail(deliveryId: string, data: MailJobData): Promise<Job<MailJobData>> {
    return mailQueue.add(MAIL_JOB_NAMES.SEND, data, {
      jobId: deliveryId,
      attempts: 2,
      backoff: { type: 'fixed', delay: 50 },
      removeOnComplete: false,
      removeOnFail: false,
    });
  }

  async function waitForDelivery(
    deliveryId: string,
    status: MailDeliveryStatus,
  ): Promise<NonNullable<Awaited<ReturnType<MailDeliveryLogService['findById']>>>> {
    return waitFor(
      () => deliveries.findById(deliveryId),
      (row) => row?.status === status,
    ).then((row) => {
      if (!row) {
        throw new Error('Delivery row was not found');
      }

      return row;
    });
  }

  async function waitForCompletedJob(jobId: string): Promise<Job<MailJobData>> {
    return waitFor(
      async () => {
        const job = await mailQueue.getJob(jobId);

        if (!job) {
          return null;
        }

        const state = await job.getState();

        return state === 'completed' && job.returnvalue !== null ? job : null;
      },
      (candidate) => candidate !== null,
    ).then((job) => {
      if (!job) {
        throw new Error('Completed mail job was not found');
      }

      return job;
    });
  }

  async function waitForFailedJob(jobId: string): Promise<Job<MailJobData>> {
    return waitFor(
      async () => {
        const job = await mailQueue.getJob(jobId);

        if (!job) {
          return null;
        }

        return (await job.getState()) === 'failed' ? job : null;
      },
      (candidate) => candidate !== null,
    ).then((job) => {
      if (!job) {
        throw new Error('Failed mail job was not found');
      }

      return job;
    });
  }

  async function findDeadLetterJob(originalJobId: string) {
    return waitFor(
      async () => {
        const jobs = await deadLetterQueue.getJobs([
          'waiting',
          'delayed',
          'active',
          'completed',
          'failed',
        ]);

        return jobs.find((candidate) => candidate.data.originalJobId === originalJobId);
      },
      (candidate) => candidate !== undefined,
    );
  }

  async function deadLetterJobsFor(originalJobId: string) {
    const jobs = await deadLetterQueue.getJobs([
      'waiting',
      'delayed',
      'active',
      'completed',
      'failed',
    ]);

    return jobs.filter((candidate) => candidate.data.originalJobId === originalJobId);
  }

  it('deduplicates mail jobs by delivery id and logs only safe identifiers', async () => {
    const recipient = `mail-dedupe-${randomUUID()}@example.com`;
    const rawToken = `raw-dedupe-token-${randomUUID()}`;
    const { deliveryId, ciphertext } = await createDelivery(
      'email_verification',
      recipient,
      rawToken,
    );
    const logger = {
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    };
    const producer = new QueueProducerService(
      undefined as never,
      logger as unknown as PinoLogger,
      mailQueue,
    );
    const data: MailJobData = {
      deliveryId,
      type: 'email_verification',
      to: recipient,
      displayName: 'Иван',
      tokenCiphertext: ciphertext,
    };
    const options = { delay: 60_000, removeOnComplete: false };

    const first = await producer.enqueueMailJob(data, options);
    const second = await producer.enqueueMailJob(data, options);

    expect(first.id).toBe(deliveryId);
    expect(second.id).toBe(first.id);

    const delayed = await mailQueue.getJobs(['delayed', 'waiting']);
    expect(delayed.filter((job) => job.id === deliveryId)).toHaveLength(1);
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(rawToken);
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(recipient);

    await first.remove();
  });

  it('sends a queued email, marks the delivery sent and keeps only the encrypted token', async () => {
    const recipient = `mail-success-${randomUUID()}@example.com`;
    const rawToken = `raw-success-token-${randomUUID()}`;
    const { deliveryId, ciphertext } = await createDelivery(
      'email_verification',
      recipient,
      rawToken,
    );
    const messageId = `<success-${randomUUID()}@authority.test>`;
    fakeProvider.send.mockResolvedValueOnce({ messageId });

    const job = await enqueueMail(deliveryId, {
      deliveryId,
      type: 'email_verification',
      to: recipient,
      displayName: 'Иван',
      tokenCiphertext: ciphertext,
    });
    const completed = await waitForCompletedJob(String(job.id));

    expect(completed.returnvalue).toMatchObject({
      deliveryId,
      status: 'sent',
      providerMessageId: messageId,
    });

    const row = await waitForDelivery(deliveryId, 'sent');
    expect(row).toMatchObject({
      status: 'sent',
      attempts: 1,
      providerMessageId: messageId,
      lastError: null,
      recipient,
      type: 'email_verification',
    });
    expect(row.sentAt).toBeInstanceOf(Date);
    expect(row.lastAttemptAt).toBeInstanceOf(Date);

    expect(fakeProvider.send).toHaveBeenCalledTimes(1);
    const sent = fakeProvider.send.mock.calls[0]?.[0] as {
      to: string;
      subject: string;
      text: string;
      html: string;
    };
    const link = `${WEB_ORIGIN}/verify-email?token=${rawToken}`;
    expect(sent.to).toBe(recipient);
    expect(sent.subject).toBe('Подтвердите email — Authority');
    expect(sent.text).toContain(link);
    expect(sent.html).toContain(link);

    const storedJob = await mailQueue.getJob(deliveryId);
    expect(JSON.stringify(storedJob?.data)).not.toContain(rawToken);
    expect(JSON.stringify(storedJob?.data)).toContain(ciphertext);
    expect(JSON.stringify(row)).not.toContain(rawToken);
    expect(await deadLetterJobsFor(String(job.id))).toHaveLength(0);
  });

  it('retries a transient SMTP failure and marks the delivery sent with a sanitized lastError', async () => {
    const recipient = `mail-retry-${randomUUID()}@example.com`;
    const rawToken = `raw-retry-token-${randomUUID()}`;
    const { deliveryId, ciphertext } = await createDelivery(
      'email_verification',
      recipient,
      rawToken,
    );
    const link = `${WEB_ORIGIN}/verify-email?token=${rawToken}`;
    const messageId = `<retry-${randomUUID()}@authority.test>`;

    fakeProvider.send
      .mockRejectedValueOnce(new Error(`421 temporary SMTP failure while opening ${link}`))
      .mockResolvedValueOnce({ messageId });

    const job = await enqueueMail(deliveryId, {
      deliveryId,
      type: 'email_verification',
      to: recipient,
      displayName: 'Иван',
      tokenCiphertext: ciphertext,
    });
    const completed = await waitForCompletedJob(String(job.id));

    expect(completed.returnvalue).toMatchObject({
      status: 'sent',
      providerMessageId: messageId,
    });
    expect(fakeProvider.send).toHaveBeenCalledTimes(2);

    const row = await waitForDelivery(deliveryId, 'sent');
    expect(row).toMatchObject({
      status: 'sent',
      attempts: 2,
      providerMessageId: messageId,
    });
    expect(row.lastError).toBeTruthy();
    expect(row.lastError).not.toContain(rawToken);
    expect(row.lastError).not.toContain(link);
    expect(row.lastError).not.toContain('token=');
    expect(row.lastError).toContain('[REDACTED');
    expect(JSON.stringify(row)).not.toContain(rawToken);

    const storedJob = await mailQueue.getJob(deliveryId);
    expect(JSON.stringify(storedJob?.data)).not.toContain(rawToken);
    expect(JSON.stringify(storedJob?.data)).toContain(ciphertext);
    expect(await deadLetterJobsFor(String(job.id))).toHaveLength(0);
  });

  it('moves a permanently failed email to the DLQ without exposing tokens or links', async () => {
    const recipient = `mail-failure-${randomUUID()}@example.com`;
    const rawToken = `raw-failure-token-${randomUUID()}`;
    const { deliveryId, ciphertext } = await createDelivery('password_reset', recipient, rawToken);
    const link = `${WEB_ORIGIN}/reset-password?token=${rawToken}`;

    fakeProvider.send.mockRejectedValue(
      new Error(
        `550 permanent SMTP failure password=hunter2 Bearer abc.def.ghi token=${rawToken} link ${link}`,
      ),
    );

    const job = await enqueueMail(deliveryId, {
      deliveryId,
      type: 'password_reset',
      to: recipient,
      displayName: 'Иван',
      tokenCiphertext: ciphertext,
    });
    const failedJob = await waitForFailedJob(String(job.id));

    expect(failedJob.attemptsMade).toBe(2);
    expect(failedJob.failedReason).toBeTruthy();
    expect(failedJob.failedReason).not.toContain(rawToken);
    expect(failedJob.failedReason).not.toContain('hunter2');
    expect(failedJob.failedReason).not.toContain('abc.def.ghi');
    expect(failedJob.failedReason).not.toContain(link);
    expect(failedJob.failedReason).toContain('[REDACTED');

    const row = await waitForDelivery(deliveryId, 'failed');
    expect(row).toMatchObject({ status: 'failed', attempts: 2 });
    expect(row.lastError).toBeTruthy();
    expect(row.lastError).not.toContain(rawToken);
    expect(row.lastError).not.toContain('hunter2');
    expect(row.lastError).not.toContain('abc.def.ghi');
    expect(row.lastError).not.toContain(link);
    expect(row.lastError).toContain('[REDACTED');
    expect(JSON.stringify(row)).not.toContain(rawToken);

    const deadLetterJob = await findDeadLetterJob(String(job.id));
    expect(deadLetterJob?.data).toMatchObject({
      originalQueue: MAIL_QUEUE,
      originalJobId: String(job.id),
      originalJobName: MAIL_JOB_NAMES.SEND,
      attemptsMade: 2,
    });
    expect(deadLetterJob?.data.failedReason).not.toContain(rawToken);
    expect(deadLetterJob?.data.failedReason).not.toContain('hunter2');
    expect(deadLetterJob?.data.failedReason).not.toContain('abc.def.ghi');
    expect(deadLetterJob?.data.failedReason).not.toContain(link);
    expect(deadLetterJob?.data.failedReason).toContain('[REDACTED');

    const deadLetterSerialized = JSON.stringify(deadLetterJob?.data);
    expect(deadLetterSerialized).not.toContain(rawToken);
    expect(deadLetterSerialized).not.toContain(link);
    expect(deadLetterSerialized).not.toContain('hunter2');
    expect(deadLetterSerialized).toContain(ciphertext);

    expect(JSON.stringify(job.data)).not.toContain(rawToken);
  });
});
