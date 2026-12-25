import type { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.schema';
import type { MailDeliveryLogService } from '../mail/mail-delivery-log.service';
import type { MailMessage, MailProvider } from '../mail/mail.provider';
import type { MailTokenCipher } from '../mail/mail-token.cipher';
import { MAIL_JOB_NAMES, MAIL_QUEUE, type MailJobData } from '../queue/queue.constants';
import type { DeadLetterService } from './dead-letter.service';
import { MailProcessor } from './mail.processor';

const RAW_TOKEN = 'raw-token-abc123';
const LINK = `https://authority.example/verify-email?token=${RAW_TOKEN}`;
const DELIVERY_ID = '22222222-2222-4222-8222-222222222222';

type MarkFailureCall = { attempts: number; error: string; final: boolean };

function createHarness() {
  const deliveries = {
    markAttempt: vi.fn(async (deliveryId: string, attempts: number) => {
      void deliveryId;
      void attempts;
    }),
    markSent: vi.fn(async (deliveryId: string, providerMessageId: string | null) => {
      void deliveryId;
      void providerMessageId;
    }),
    markFailure: vi.fn(async (deliveryId: string, input: MarkFailureCall) => {
      void deliveryId;
      void input;
    }),
  };
  const cipher = {
    decrypt: vi.fn((ciphertext: string) => {
      void ciphertext;
      return RAW_TOKEN;
    }),
  };
  const provider = {
    send: vi.fn(async (message: MailMessage) => {
      void message;
      return { messageId: '<msg-1@test>' };
    }),
  };
  const deadLetter = {
    handleFailure: vi.fn(async (job: Job, error: Error) => {
      void job;
      void error;
      return true;
    }),
  };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const config = {
    get: vi.fn((key: string) => (key === 'WEB_ORIGIN' ? 'https://authority.example' : undefined)),
  };
  const processor = new MailProcessor(
    logger as unknown as PinoLogger,
    config as unknown as ConfigService<Env, true>,
    deliveries as unknown as MailDeliveryLogService,
    cipher as unknown as MailTokenCipher,
    provider as unknown as MailProvider,
    deadLetter as unknown as DeadLetterService,
  );

  return { processor, deliveries, cipher, provider, deadLetter, logger };
}

function makeJob(
  overrides: { attemptsMade?: number; attempts?: number; data?: Partial<MailJobData> } = {},
): Job<MailJobData> {
  return {
    id: DELIVERY_ID,
    name: MAIL_JOB_NAMES.SEND,
    data: {
      deliveryId: DELIVERY_ID,
      type: 'email_verification',
      to: 'user@example.com',
      displayName: 'Иван',
      tokenCiphertext: 'encrypted-token',
      ...overrides.data,
    },
    attemptsMade: overrides.attemptsMade ?? 0,
    opts: { attempts: overrides.attempts ?? 5 },
    queueName: MAIL_QUEUE,
  } as unknown as Job<MailJobData>;
}

describe('MailProcessor', () => {
  it('renders the template, sends the message and marks the delivery sent', async () => {
    const harness = createHarness();
    harness.provider.send.mockResolvedValueOnce({ messageId: '<msg-1@test>' });
    const job = makeJob();

    const result = await harness.processor.process(job);

    expect(harness.deliveries.markAttempt).toHaveBeenCalledWith(DELIVERY_ID, 1);
    expect(harness.cipher.decrypt).toHaveBeenCalledWith('encrypted-token');
    expect(harness.provider.send).toHaveBeenCalledWith({
      to: 'user@example.com',
      subject: 'Подтвердите email — Authority',
      text: expect.stringContaining(LINK),
      html: expect.stringContaining(LINK),
    });
    expect(harness.deliveries.markSent).toHaveBeenCalledWith(DELIVERY_ID, '<msg-1@test>');
    expect(harness.deliveries.markFailure).not.toHaveBeenCalled();
    expect(result).toEqual({
      deliveryId: DELIVERY_ID,
      status: 'sent',
      providerMessageId: '<msg-1@test>',
    });
    expect(JSON.stringify(job.data)).not.toContain(RAW_TOKEN);
    expect(JSON.stringify(harness.logger.info.mock.calls)).not.toContain(RAW_TOKEN);
  });

  it('marks a transient failure as retrying with a sanitized error, then sends on retry', async () => {
    const harness = createHarness();
    harness.provider.send
      .mockRejectedValueOnce(new Error(`SMTP 421 temporary failure while opening ${LINK}`))
      .mockResolvedValueOnce({ messageId: '<msg-2@test>' });

    let firstError: unknown;

    try {
      await harness.processor.process(makeJob({ attemptsMade: 0, attempts: 2 }));
    } catch (error) {
      firstError = error;
    }

    expect(firstError).toBeInstanceOf(Error);
    const firstMessage = (firstError as Error).message;
    expect(firstMessage).not.toContain(RAW_TOKEN);
    expect(firstMessage).not.toContain('token=');
    expect(firstMessage).toContain('[REDACTED');

    expect(harness.deliveries.markFailure).toHaveBeenCalledTimes(1);
    const [failureId, failure] = harness.deliveries.markFailure.mock.calls[0] ?? [];
    expect(failureId).toBe(DELIVERY_ID);
    expect(failure).toMatchObject({ attempts: 1, final: false });
    expect(failure?.error).not.toContain(RAW_TOKEN);
    expect(failure?.error).not.toContain('token=');
    expect(failure?.error).toContain('[REDACTED');
    expect(JSON.stringify(harness.logger.warn.mock.calls)).not.toContain(RAW_TOKEN);
    expect(JSON.stringify(harness.logger.warn.mock.calls)).not.toContain('token=');
    expect(harness.deliveries.markSent).not.toHaveBeenCalled();

    const result = await harness.processor.process(makeJob({ attemptsMade: 1, attempts: 2 }));

    expect(harness.deliveries.markAttempt).toHaveBeenNthCalledWith(2, DELIVERY_ID, 2);
    expect(harness.deliveries.markSent).toHaveBeenCalledWith(DELIVERY_ID, '<msg-2@test>');
    expect(result).toEqual({
      deliveryId: DELIVERY_ID,
      status: 'sent',
      providerMessageId: '<msg-2@test>',
    });
  });

  it('marks the final failure and passes only a sanitized error to the dead-letter handler', async () => {
    const harness = createHarness();
    harness.provider.send.mockRejectedValueOnce(
      new Error(`SMTP 550 password=hunter2 token=${RAW_TOKEN} Bearer abc.def.ghi link ${LINK}`),
    );
    const job = makeJob({ attemptsMade: 1, attempts: 2 });
    let error: unknown;

    try {
      await harness.processor.process(job);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).not.toContain(RAW_TOKEN);
    expect(message).not.toContain('hunter2');
    expect(message).not.toContain('abc.def.ghi');
    expect(message).not.toContain(`token=${RAW_TOKEN}`);
    expect(message).toContain('[REDACTED');

    const [failureId, failure] = harness.deliveries.markFailure.mock.calls[0] ?? [];
    expect(failureId).toBe(DELIVERY_ID);
    expect(failure).toMatchObject({ attempts: 2, final: true });
    expect(failure?.error).not.toContain(RAW_TOKEN);
    expect(failure?.error).not.toContain('hunter2');
    expect(failure?.error).not.toContain('abc.def.ghi');

    expect(JSON.stringify(harness.logger.warn.mock.calls)).not.toContain(RAW_TOKEN);
    expect(JSON.stringify(harness.logger.warn.mock.calls)).not.toContain('hunter2');

    await harness.processor.onFailed(job, error as Error);
    expect(harness.deadLetter.handleFailure).toHaveBeenCalledWith(job, error);
    expect((error as Error).message ?? '').not.toContain(RAW_TOKEN);
  });

  it('rejects malformed payloads before touching the journal or provider', async () => {
    const harness = createHarness();
    const job = makeJob({ data: { tokenCiphertext: '' } });

    await expect(harness.processor.process(job)).rejects.toThrow('Invalid mail job payload');
    expect(harness.deliveries.markAttempt).not.toHaveBeenCalled();
    expect(harness.provider.send).not.toHaveBeenCalled();
  });

  it('sanitizes worker-level errors in logs', () => {
    const harness = createHarness();

    harness.processor.onWorkerError(new Error(`Worker crashed while processing ${LINK}`));

    expect(harness.logger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(harness.logger.error.mock.calls)).not.toContain(RAW_TOKEN);
  });
});
