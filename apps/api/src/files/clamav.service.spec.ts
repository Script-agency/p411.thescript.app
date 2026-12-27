import type { AddressInfo, Socket } from 'node:net';
import { createServer, type Server } from 'node:net';
import { Readable } from 'node:stream';

import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.schema';
import { ClamAvService } from './clamav.service';

const servers: Server[] = [];

async function startPausedClamAv(response: string): Promise<{
  port: number;
  received: () => Buffer;
  hasSocket: () => boolean;
  resume: () => void;
}> {
  let received = Buffer.alloc(0);
  let activeSocket: Socket | undefined;
  const server = createServer((socket) => {
    activeSocket = socket;
    socket.on('error', () => undefined);
    socket.pause();
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  return {
    port: (server.address() as AddressInfo).port,
    received: () => received,
    hasSocket: () => activeSocket !== undefined,
    resume: () => {
      const socket = activeSocket;

      if (!socket) {
        throw new Error('ClamAV socket is not connected');
      }

      socket.on('data', (chunk: Buffer) => {
        received = Buffer.concat([received, chunk]);

        if (
          received.length >= 4 &&
          received.subarray(received.length - 4).equals(Buffer.from([0, 0, 0, 0]))
        ) {
          socket.write(response);
          socket.end();
        }
      });
      socket.resume();
    },
  };
}

async function startClamAv(response: string): Promise<{ port: number; received: () => Buffer }> {
  let received = Buffer.alloc(0);
  const server = createServer((socket) => {
    socket.on('data', (chunk) => {
      const bufferChunk = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      received = Buffer.concat([received, bufferChunk]);

      if (
        received.length >= 4 &&
        received.subarray(received.length - 4).equals(Buffer.from([0, 0, 0, 0]))
      ) {
        socket.write(response);
        socket.end();
      }
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  return {
    port: (server.address() as AddressInfo).port,
    received: () => received,
  };
}

function serviceFor(port: number): ClamAvService {
  const config = {
    get: vi.fn((key: keyof Env) => {
      if (key === 'CLAMAV_HOST') {
        return '127.0.0.1';
      }

      if (key === 'CLAMAV_PORT') {
        return port;
      }

      return undefined;
    }),
  } as unknown as ConfigService<Env, true>;

  return new ClamAvService(config);
}

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

describe('ClamAvService', () => {
  it('streams a buffer and reports an infected result', async () => {
    const clam = await startClamAv('stream: Eicar-Test-Signature FOUND\0');
    const result = await serviceFor(clam.port).scanBuffer(Buffer.from('EICAR'));

    expect(result).toBe('infected');
    expect(clam.received().toString('latin1')).toContain('zINSTREAM\0');
  });

  it('reports a clean result', async () => {
    const clam = await startClamAv('stream: OK\0');
    const result = await serviceFor(clam.port).scanBuffer(Buffer.from('safe'));

    expect(result).toBe('clean');
  });

  it('streams a readable source with zINSTREAM framing', async () => {
    const clam = await startClamAv('stream: OK\0');
    const source = Readable.from([Buffer.from('abc'), Buffer.from('def')]);
    const result = await serviceFor(clam.port).scanStream(source);

    expect(result).toBe('clean');
    const received = clam.received();
    expect(received.subarray(0, 10).toString('latin1')).toBe('zINSTREAM\0');
    expect(received.includes(Buffer.from('abc'))).toBe(true);
    expect(received.includes(Buffer.from('def'))).toBe(true);
    expect(received.subarray(received.length - 4)).toEqual(Buffer.from([0, 0, 0, 0]));
  });

  it('applies backpressure while scanning a large stream', async () => {
    const clam = await startPausedClamAv('stream: OK\0');
    const chunkSize = 64 * 1024;
    const totalChunks = 256;
    let produced = 0;
    const source = new Readable({
      highWaterMark: chunkSize,
      read() {
        if (produced >= totalChunks) {
          this.push(null);
          return;
        }

        produced += 1;
        this.push(Buffer.alloc(chunkSize, (produced % 255) + 1));
      },
    });

    const scanning = serviceFor(clam.port).scanStream(source);
    const deadline = Date.now() + 2000;

    while ((produced === 0 || !clam.hasSocket()) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    await new Promise((resolve) => setTimeout(resolve, 75));
    const producedBeforeResume = produced;

    expect(producedBeforeResume).toBeGreaterThan(0);
    expect(producedBeforeResume).toBeLessThan(totalChunks);

    clam.resume();
    await expect(scanning).resolves.toBe('clean');
    expect(produced).toBe(totalChunks);
  });
});
