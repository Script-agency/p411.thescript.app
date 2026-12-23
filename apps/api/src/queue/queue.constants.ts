import type { DefaultJobOptions } from 'bullmq';

export const SYSTEM_QUEUE = 'authority-system';
export const DEAD_LETTER_QUEUE = 'authority-dead-letter';

export const SYSTEM_JOB_NAMES = {
  ECHO: 'system.echo',
} as const;

export type SystemJobName = (typeof SYSTEM_JOB_NAMES)[keyof typeof SYSTEM_JOB_NAMES];

export interface SystemEchoJobData {
  message: string;
  correlationId?: string;
}

export type SystemJobData = SystemEchoJobData;

export interface DeadLetterJobData {
  originalQueue: string;
  originalJobId: string;
  originalJobName: string;
  data: unknown;
  failedReason: string;
  attemptsMade: number;
  failedAt: string;
}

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
  removeOnFail: false,
};

export const DEAD_LETTER_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 1,
  removeOnComplete: false,
  removeOnFail: false,
};

export function createDeadLetterJobId(jobId: string): string {
  return `dlq-${jobId.replace(/[^A-Za-z0-9_-]/g, '-')}`;
}
