import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createConnection } from 'node:net';

import type { Env } from '../config/env.schema';

export type ClamAvScanResult = 'clean' | 'infected' | 'failed';

const SCAN_TIMEOUT_MS = 30_000;
const CHUNK_SIZE = 64 * 1024;

@Injectable()
export class ClamAvService {
  constructor(private readonly config: ConfigService<Env, true>) {}

  scanBuffer(buffer: Buffer): Promise<ClamAvScanResult> {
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
        socket.destroy();
        resolve(result);
      };

      socket.setTimeout(SCAN_TIMEOUT_MS, () => finish('failed'));
      socket.on('error', () => finish('failed'));
      socket.on('close', () => finish('failed'));
      socket.on('data', (chunk) => {
        response += chunk.toString('utf8');
        const terminatorIndex = response.indexOf('\0');

        if (terminatorIndex === -1) {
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
        socket.write('zINSTREAM\0');

        for (let offset = 0; offset < buffer.length; offset += CHUNK_SIZE) {
          const chunk = buffer.subarray(offset, offset + CHUNK_SIZE);
          const length = Buffer.alloc(4);
          length.writeUInt32BE(chunk.length, 0);
          socket.write(length);
          socket.write(chunk);
        }

        socket.write(Buffer.alloc(4));
        socket.end();
      });
    });
  }
}
