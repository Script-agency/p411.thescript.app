import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';

import type { Database } from '../auth/auth.types';
import { mailDeliveries, type MailDelivery } from '../database/schema';
import { DRIZZLE } from '../infrastructure/infrastructure.tokens';
import { sanitizeMailError } from './mail-redaction';
import type { MailType } from './mail.types';

export interface CreateQueuedMailInput {
  type: MailType;
  recipient: string;
}

export interface MarkMailFailureInput {
  attempts: number;
  error: unknown;
  final: boolean;
}

/**
 * Journal of outbound emails. Only delivery metadata is stored: token, link,
 * body, password and other secrets never reach this table.
 */
@Injectable()
export class MailDeliveryLogService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async createQueued(input: CreateQueuedMailInput): Promise<MailDelivery> {
    const [delivery] = await this.db
      .insert(mailDeliveries)
      .values({
        type: input.type,
        recipient: input.recipient.slice(0, 320),
      })
      .returning();

    if (!delivery) {
      throw new Error('Mail delivery was not created');
    }

    return delivery;
  }

  async markAttempt(deliveryId: string, attempts: number): Promise<void> {
    const now = new Date();

    await this.db
      .update(mailDeliveries)
      .set({
        attempts: Math.max(0, Math.trunc(attempts)),
        lastAttemptAt: now,
        updatedAt: now,
      })
      .where(eq(mailDeliveries.id, deliveryId));
  }

  async markSent(deliveryId: string, providerMessageId: string | null): Promise<void> {
    const now = new Date();

    await this.db
      .update(mailDeliveries)
      .set({
        status: 'sent',
        providerMessageId: providerMessageId ? providerMessageId.slice(0, 255) : null,
        sentAt: now,
        lastAttemptAt: now,
        updatedAt: now,
      })
      .where(eq(mailDeliveries.id, deliveryId));
  }

  async markFailure(deliveryId: string, input: MarkMailFailureInput): Promise<void> {
    const now = new Date();

    await this.db
      .update(mailDeliveries)
      .set({
        status: input.final ? 'failed' : 'retrying',
        attempts: Math.max(0, Math.trunc(input.attempts)),
        lastError: sanitizeMailError(input.error),
        lastAttemptAt: now,
        updatedAt: now,
      })
      .where(eq(mailDeliveries.id, deliveryId));
  }

  async findById(deliveryId: string): Promise<MailDelivery | undefined> {
    const [delivery] = await this.db
      .select()
      .from(mailDeliveries)
      .where(eq(mailDeliveries.id, deliveryId))
      .limit(1);

    return delivery;
  }
}
