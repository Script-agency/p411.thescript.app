import { NestFactory } from '@nestjs/core';
import { Queue, type Job } from 'bullmq';
import type { PinoLogger } from 'nestjs-pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { QueueProducerService } from '../src/queue/queue-producer.service';
import {
  DEAD_LETTER_QUEUE,
  MAIL_QUEUE,
  SYSTEM_JOB_NAMES,
  SYSTEM_QUEUE,
  type DeadLetterJobData,
  type SystemJobData,
} from '../src/queue/queue.constants';
import { QueueMetricsService } from '../src/worker/queue-metrics.service';
import { WorkerModule } from '../src/worker/worker.module';

const runRedisTests = process.env.RUN_REDIS_TESTS === '1' && Boolean(process.env.REDIS_URL);

const connection = {
  url: process.env.REDIS_URL ?? 'redis://localhost:6379',
  maxRetriesPerRequest: null,
};

async function waitFor<T>(
  action: () => Promise<T>,
  predicate: (value: T) => boolean,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const value = await action();

    if (predicate(value)) {
      return value;
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error('Condition was not reached before timeout');
}

async function waitForJobState(
  queue: Queue,
  jobId: string,
  state: string,
  timeoutMs = 10_000,
): Promise<Job> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const job = await queue.getJob(jobId);

    if (job && (await job.getState()) === state) {
      // BullMQ can expose `completed` slightly before persisting returnvalue.
      if (state !== 'completed' || job.returnvalue !== null) {
        return job;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error(`Job ${jobId} did not reach state ${state} before timeout`);
}

describe.skipIf(!runRedisTests)('BullMQ queues integration', () => {
  let application: Awaited<ReturnType<typeof NestFactory.createApplicationContext>>;
  let systemQueue: Queue<SystemJobData>;
  let deadLetterQueue: Queue<DeadLetterJobData>;

  beforeAll(async () => {
    systemQueue = new Queue<SystemJobData>(SYSTEM_QUEUE, { connection });
    deadLetterQueue = new Queue<DeadLetterJobData>(DEAD_LETTER_QUEUE, { connection });

    await systemQueue.obliterate({ force: true });
    await deadLetterQueue.obliterate({ force: true });

    application = await NestFactory.createApplicationContext(WorkerModule, {
      logger: false,
    });
  });

  afterAll(async () => {
    await application?.close();
    await systemQueue?.obliterate({ force: true });
    await deadLetterQueue?.obliterate({ force: true });
    await systemQueue?.close();
    await deadLetterQueue?.close();
  });

  it('processes a job in the worker context', async () => {
    const job = await systemQueue.add(
      SYSTEM_JOB_NAMES.ECHO,
      { message: 'hello worker', correlationId: 'queue-test-success' },
      {
        attempts: 1,
        removeOnComplete: false,
      },
    );

    expect(job.id).toBeDefined();

    const completed = await waitFor(
      async () => {
        const candidate = await systemQueue.getJob(String(job.id));

        if (!candidate) {
          return null;
        }

        const state = await candidate.getState();

        // BullMQ can expose `completed` slightly before persisting returnvalue.
        return state === 'completed' && candidate.returnvalue !== null ? candidate : null;
      },
      (candidate) => candidate !== null,
    );

    if (!completed) {
      throw new Error('Completed job was not found');
    }

    expect(completed.returnvalue).toMatchObject({
      message: 'hello worker',
    });
  });

  it('retries a failed job and moves it to DLQ after final failure', async () => {
    const job = await systemQueue.add(
      'system.unknown',
      { message: 'will fail' },
      {
        attempts: 2,
        backoff: {
          type: 'fixed',
          delay: 50,
        },
        removeOnFail: false,
      },
    );

    const failed = await waitForJobState(systemQueue, String(job.id), 'failed');

    expect(failed.attemptsMade).toBe(2);

    const deadLetterJob = await waitFor(
      async () => {
        const jobs = await deadLetterQueue.getJobs([
          'waiting',
          'delayed',
          'active',
          'completed',
          'failed',
        ]);

        return jobs.find((candidate) => candidate.data.originalJobId === String(job.id));
      },
      (candidate) => candidate !== undefined,
    );

    expect(deadLetterJob?.data).toMatchObject({
      originalQueue: SYSTEM_QUEUE,
      originalJobId: String(job.id),
      originalJobName: 'system.unknown',
      attemptsMade: 2,
    });
  });

  it('deduplicates enqueue by job id', async () => {
    const logger = {
      info: vi.fn(),
    } as unknown as PinoLogger;
    const producer = new QueueProducerService(systemQueue, logger);
    const jobId = `idempotency-${Date.now()}`;
    const options = {
      jobId,
      delay: 60_000,
      removeOnComplete: false,
    };

    const first = await producer.enqueueSystemJob(
      SYSTEM_JOB_NAMES.ECHO,
      { message: 'deduplicated' },
      options,
    );
    const second = await producer.enqueueSystemJob(
      SYSTEM_JOB_NAMES.ECHO,
      { message: 'deduplicated' },
      options,
    );

    expect(second.id).toBe(first.id);

    const jobs = await systemQueue.getJobs(['delayed', 'waiting']);
    expect(jobs.filter((job) => job.id === jobId)).toHaveLength(1);

    await first.remove();
  });

  it('collects queue metrics', async () => {
    const metricsService = application.get(QueueMetricsService);
    const snapshot = await metricsService.getSnapshot();

    expect(snapshot.queue).toBe(SYSTEM_QUEUE);
    expect(snapshot.deadLetterQueue).toBe(DEAD_LETTER_QUEUE);
    expect(snapshot.mailQueue).toBe(MAIL_QUEUE);
    expect(snapshot.counts).toHaveProperty('waiting');
    expect(snapshot.mailCounts).toHaveProperty('waiting');
    expect(snapshot.deadLetterCounts).toHaveProperty('waiting');
    expect(snapshot.oldestWaitingAgeMs === null || snapshot.oldestWaitingAgeMs >= 0).toBe(true);
    expect(snapshot.mailOldestWaitingAgeMs === null || snapshot.mailOldestWaitingAgeMs >= 0).toBe(
      true,
    );
  });

  it('keeps a queued job after a worker restart', async () => {
    const job = await systemQueue.add(
      SYSTEM_JOB_NAMES.ECHO,
      { message: 'survives restart' },
      {
        attempts: 1,
        delay: 3000,
        removeOnComplete: false,
      },
    );

    await application.close();
    application = await NestFactory.createApplicationContext(WorkerModule, {
      logger: false,
    });

    const completed = await waitForJobState(systemQueue, String(job.id), 'completed', 15_000);

    expect(completed.returnvalue).toMatchObject({
      message: 'survives restart',
    });
  });
});
