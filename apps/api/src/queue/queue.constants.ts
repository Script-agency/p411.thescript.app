import type { DefaultJobOptions } from 'bullmq';

import type { MailType } from '../mail/mail.types';

const QUEUE_NAMESPACE = process.env.NODE_ENV === 'test' ? 'authority-test' : 'authority';

export const SYSTEM_QUEUE = `${QUEUE_NAMESPACE}-system`;
export const MAIL_QUEUE = `${QUEUE_NAMESPACE}-mail`;
export const DEAD_LETTER_QUEUE = `${QUEUE_NAMESPACE}-dead-letter`;

export const MAIL_JOB_NAMES = {
  SEND: 'mail.send',
} as const;

export type MailJobName = (typeof MAIL_JOB_NAMES)[keyof typeof MAIL_JOB_NAMES];

export interface MailJobData {
  deliveryId: string;
  type: MailType;
  to: string;
  displayName: string;
  tokenCiphertext: string;
  roomName?: string;
  inviterName?: string;
}

export const SYSTEM_JOB_NAMES = {
  ECHO: 'system.echo',
  ATTACHMENT_SCAN: 'attachment.scan',
} as const;

export type SystemJobName = (typeof SYSTEM_JOB_NAMES)[keyof typeof SYSTEM_JOB_NAMES];

export interface SystemEchoJobData {
  message: string;
  correlationId?: string;
}

export interface AttachmentScanJobData {
  attachmentId: string;
  storageKey: string;
  correlationId?: string;
}

export type SystemJobData = SystemEchoJobData | AttachmentScanJobData;

export interface DeadLetterJobData {
  originalQueue: string;
  originalJobId: string;
  originalJobName: string;
  data: unknown;
  failedReason: string;
  attemptsMade: number;
  failedAt: string;
}

export const FAILED_JOB_RETENTION_SECONDS = 7 * 24 * 60 * 60;
export const FAILED_JOB_RETENTION_COUNT = 1000;
export const DEAD_LETTER_RETENTION_SECONDS = 30 * 24 * 60 * 60;
export const DEAD_LETTER_RETENTION_COUNT = 5000;
export const DEAD_LETTER_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

export const DEFAULT_SYSTEM_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 5,
  backoff: {
    type: 'exponential',
    delay: 1000,
  },
  removeOnComplete: {
    age: 24 * 60 * 60,
    count: 1000,
  },
  removeOnFail: {
    age: FAILED_JOB_RETENTION_SECONDS,
    count: FAILED_JOB_RETENTION_COUNT,
  },
};

export const DEFAULT_MAIL_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 5,
  backoff: {
    type: 'exponential',
    delay: 5000,
  },
  removeOnComplete: {
    age: 7 * 24 * 60 * 60,
    count: 1000,
  },
  removeOnFail: {
    age: FAILED_JOB_RETENTION_SECONDS,
    count: FAILED_JOB_RETENTION_COUNT,
  },
};

export const DEAD_LETTER_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 1,
  removeOnComplete: {
    age: DEAD_LETTER_RETENTION_SECONDS,
    count: DEAD_LETTER_RETENTION_COUNT,
  },
  removeOnFail: {
    age: DEAD_LETTER_RETENTION_SECONDS,
    count: DEAD_LETTER_RETENTION_COUNT,
  },
};

export function createDeadLetterJobId(jobId: string): string {
  return `dlq-${jobId.replace(/[^A-Za-z0-9_-]/g, '-')}`;
}
