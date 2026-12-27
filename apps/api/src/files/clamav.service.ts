import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createConnection, type Socket } from 'node:net';
import { Readable } from 'node:stream';

import type { Env } from '../config/env.schema';

export type ClamAvScanResult = 'clean' | 'infected' | 'failed';

const SCAN_TIMEOUT_MS = 30_000;
const CHUNK_SIZE = 64 * 1024;
const MAX_RESPONSE_LENGTH = 4096;

function writeWithBackpressure(socket: Socket, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    if (socket.destroyed || !socket.writable) {
      reject(new Error('ClamAV socket is closed'));
      return;
    }

    const cleanup = () => {
      socket.removeListener('drain', onDrain);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('ClamAV socket error'));
    };
    const onClose = () => {
      cleanup();
      reject(new Error('ClamAV socket closed'));
    };

    socket.once('drain', onDrain);
    socket.once('error', onError);
    socket.once('close', onClose);

    if (socket.write(data)) {
      cleanup();
      resolve();
    }
  });
}

@Injectable()
export class ClamAvService {
  constructor(private readonly config: ConfigService<Env, true>) {}

  scanStream(source: Readable): Promise<ClamAvScanResult> {
    return new Promise((resolve) => {
      const socket = createConnection({
        host: this.config.get('CLAMAV_HOST', { infer: true }),
        port: this.config.get('CLAMAV_PORT', { infer: true }),
      });
      let response = '';
      let settled = false;

      const finish = (result: ClamAvScanResult): void => {
        if (settled) {
          return;
        }

        settled = true;
        source.destroy();
        socket.destroy();
        resolve(result);
      };

      source.once('error', () => finish('failed'));
      socket.setTimeout(SCAN_TIMEOUT_MS, () => finish('failed'));
      socket.on('error', () => finish('failed'));
      socket.on('close', () => finish('failed'));
      socket.on('data', (chunk) => {
        response += chunk.toString('utf8');
        const terminatorIndex = response.indexOf('\0');

        if (terminatorIndex === -1) {
          if (response.length > MAX_RESPONSE_LENGTH) {
            finish('failed');
          }
          return;
        }

        const line = response.slice(0, terminatorIndex);

        if (line.includes('FOUND')) {
          finish('infected');
        } else if (line.includes('OK')) {
          finish('clean');
        } else {
          finish('failed');
        }
      });

      socket.on('connect', () => {
        void (async () => {
          try {
            await writeWithBackpressure(socket, Buffer.from('zINSTREAM\0'));

            for await (const rawChunk of source) {
              if (settled) {
                return;
              }

              const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);

              for (let offset = 0; offset < chunk.length; offset += CHUNK_SIZE) {
                const part = chunk.subarray(offset, offset + CHUNK_SIZE);

                if (part.length === 0) {
                  continue;
                }

                const length = Buffer.allocUnsafe(4);
                length.writeUInt32BE(part.length, 0);
                await writeWithBackpressure(socket, length);
                await writeWithBackpressure(socket, part);
              }
            }

            if (settled) {
              return;
            }

            await writeWithBackpressure(socket, Buffer.alloc(4));
            socket.end();
          } catch {
            finish('failed');
          }
        })();
      });
    });
  }

  scanBuffer(buffer: Buffer): Promise<ClamAvScanResult> {
    return this.scanStream(Readable.from([buffer]));
  }
}
