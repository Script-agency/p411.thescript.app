import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';

import type { QueueProducerService } from '../queue/queue-producer.service';
import type { MailDeliveryLogService } from './mail-delivery-log.service';
import type { MailTokenCipher } from './mail-token.cipher';
import { MailService } from './mail.service';

const DELIVERY_ID = '11111111-1111-4111-8111-111111111111';

function createHarness() {
  const deliveries = {
    createQueued: vi.fn(async (input: { type: string; recipient: string }) => ({
      id: DELIVERY_ID,
      type: input.type,
      recipient: input.recipient,
    })),
    markFailure: vi.fn(
      async (deliveryId: string, failure: { attempts: number; error: string; final: boolean }) => {
        void deliveryId;
        void failure;
      },
    ),
  };
  const cipher = {
    encrypt: vi.fn((token: string) => {
      void token;
      return 'ciphertext-opaque';
    }),
  };
  const queue = {
    enqueueMailJob: vi.fn(async (data: { deliveryId: string }) => ({ id: data.deliveryId })),
  };
  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  const service = new MailService(
    deliveries as unknown as MailDeliveryLogService,
    cipher as unknown as MailTokenCipher,
    queue as unknown as QueueProducerService,
    logger as unknown as PinoLogger,
  );

  return { service, deliveries, cipher, queue, logger };
}

describe('MailService', () => {
  it('creates a delivery, encrypts the token and enqueues a job without the raw token', async () => {
    const { service, deliveries, cipher, queue, logger } = createHarness();
    const rawToken = 'raw-verification-token';

    await service.sendVerificationEmail({
      to: 'user@example.com',
      displayName: 'Иван',
      token: rawToken,
    });

    expect(deliveries.createQueued).toHaveBeenCalledWith({
      type: 'email_verification',
      recipient: 'user@example.com',
    });
    expect(cipher.encrypt).toHaveBeenCalledWith(rawToken);
    expect(queue.enqueueMailJob).toHaveBeenCalledWith({
      deliveryId: DELIVERY_ID,
      type: 'email_verification',
      to: 'user@example.com',
      displayName: 'Иван',
      tokenCiphertext: 'ciphertext-opaque',
    });
    expect(deliveries.markFailure).not.toHaveBeenCalled();

    const payload = queue.enqueueMailJob.mock.calls[0]?.[0];
    expect(JSON.stringify(payload)).not.toContain(rawToken);
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(rawToken);

    const createOrder = deliveries.createQueued.mock.invocationCallOrder[0] ?? 0;
    const encryptOrder = cipher.encrypt.mock.invocationCallOrder[0] ?? 0;
    const enqueueOrder = queue.enqueueMailJob.mock.invocationCallOrder[0] ?? 0;
    expect(createOrder).toBeLessThan(encryptOrder);
    expect(encryptOrder).toBeLessThan(enqueueOrder);
  });

  it('enqueues password reset and room invitation types', async () => {
    const { service, queue } = createHarness();

    await service.sendPasswordResetEmail({
      to: 'reset@example.com',
      displayName: 'Пётр',
      token: 'reset-token',
    });
    await service.sendRoomInvitationEmail({
      to: 'invite@example.com',
      displayName: 'Анна',
      token: 'invite-token',
      roomName: 'Frontend',
      inviterName: 'Иван',
    });

    expect(queue.enqueueMailJob).toHaveBeenNthCalledWith(1, {
      deliveryId: DELIVERY_ID,
      type: 'password_reset',
      to: 'reset@example.com',
      displayName: 'Пётр',
      tokenCiphertext: 'ciphertext-opaque',
    });
    expect(queue.enqueueMailJob).toHaveBeenNthCalledWith(2, {
      deliveryId: DELIVERY_ID,
      type: 'room_invitation',
      to: 'invite@example.com',
      displayName: 'Анна',
      tokenCiphertext: 'ciphertext-opaque',
      roomName: 'Frontend',
      inviterName: 'Иван',
    });
  });

  it('marks the delivery failed with a sanitized error and throws safely when enqueueing fails', async () => {
    const { service, deliveries, queue, logger } = createHarness();
    const rawToken = 'raw-secret-token';
    queue.enqueueMailJob.mockRejectedValueOnce(
      new Error(`Redis failure while queueing token=${rawToken}`),
    );

    let thrown: unknown;

    try {
      await service.sendVerificationEmail({
        to: 'user@example.com',
        displayName: 'Иван',
        token: rawToken,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const message = (thrown as Error).message;
    expect(message).not.toContain(rawToken);
    expect(message).toContain('[REDACTED]');

    expect(deliveries.markFailure).toHaveBeenCalledTimes(1);
    const [deliveryId, failure] = deliveries.markFailure.mock.calls[0] ?? [];
    expect(deliveryId).toBe(DELIVERY_ID);
    if (!failure) {
      throw new Error('Mark failure call is missing');
    }
    expect(failure).toMatchObject({ attempts: 0, final: true });
    expect(failure.error).not.toContain(rawToken);
    expect(failure.error).toContain('[REDACTED]');

    expect(JSON.stringify(deliveries.markFailure.mock.calls)).not.toContain(rawToken);
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain(rawToken);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(rawToken);
  });

  it('propagates journal creation failures without enqueueing', async () => {
    const { service, deliveries, queue } = createHarness();
    deliveries.createQueued.mockRejectedValueOnce(new Error('database unavailable'));

    await expect(
      service.sendPasswordResetEmail({
        to: 'user@example.com',
        displayName: 'Иван',
        token: 'raw-token',
      }),
    ).rejects.toThrow('database unavailable');
    expect(queue.enqueueMailJob).not.toHaveBeenCalled();
  });
});
