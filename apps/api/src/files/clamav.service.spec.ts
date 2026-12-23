import type { AddressInfo } from 'node:net';
import { createServer, type Server } from 'node:net';

import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.schema';
import { ClamAvService } from './clamav.service';

const servers: Server[] = [];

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
});
