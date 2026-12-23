import type { Request } from 'express';

export interface RequestLog {
  error: (details: Record<string, unknown>, message?: string) => void;
  warn: (details: Record<string, unknown>, message?: string) => void;
}

export type RequestWithContext = Request & {
  id?: string;
  log?: RequestLog;
};
