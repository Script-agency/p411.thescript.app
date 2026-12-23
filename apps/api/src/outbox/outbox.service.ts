import { Injectable } from '@nestjs/common';

import type { Database } from '../auth/auth.types';
import { outboxEvents } from '../database/schema';

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export type OutboxEventInput = {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload?: Record<string, unknown>;
};

@Injectable()
export class OutboxService {
  async publish(transaction: Transaction, event: OutboxEventInput): Promise<void> {
    await transaction.insert(outboxEvents).values({
      eventType: event.eventType,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      payload: {
        ...event.payload,
        version: Date.now(),
      },
    });
  }
}
