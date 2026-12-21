import { appendFileSync } from 'node:fs';
import { errorLogPath } from '@tracker/core';
import { requiredText } from './fields.ts';
import { HttpError } from './http-json.ts';
import { ok, type Route } from './routes.ts';

export type ClientErrorSource = 'dictation';

export interface ClientErrorLog {
  readonly record: (source: ClientErrorSource, code: string) => boolean;
}

export interface ClientErrorLogOptions {
  readonly home: string;
  readonly limit?: number;
  readonly windowMs?: number;
  readonly now?: () => number;
}

const defaultReportLimit = 20;
const defaultReportWindowMs = 60_000;
const clientErrorSources: readonly ClientErrorSource[] = ['dictation'];
const errorCodePattern = /^[a-z][a-z0-9-]{0,63}$/;

export function createClientErrorLog(options: ClientErrorLogOptions): ClientErrorLog {
  const limit = options.limit ?? defaultReportLimit;
  const windowMs = options.windowMs ?? defaultReportWindowMs;
  const now = options.now ?? Date.now;
  let recentReports: number[] = [];
  return {
    record: (source, code) => {
      const at = now();
      recentReports = recentReports.filter((reportedAt) => at - reportedAt <= windowMs);
      if (recentReports.length >= limit) return false;
      recentReports.push(at);
      try {
        appendFileSync(
          errorLogPath(options.home),
          `${new Date().toISOString()} ${source}: ${code}\n`,
        );
      } catch {
        return true;
      }
      return true;
    },
  };
}

function clientErrorSourceOf(raw: string): ClientErrorSource {
  const source = clientErrorSources.find((known) => known === raw);
  if (source === undefined) throw new HttpError(400, 'source must be dictation');
  return source;
}

function errorCodeOf(raw: string): string {
  if (!errorCodePattern.test(raw)) throw new HttpError(400, 'code must be a short error code');
  return raw;
}

export const clientErrorRoutes: readonly Route[] = [
  {
    method: 'POST',
    pattern: /^\/api\/client-errors$/,
    automatic: true,
    changesData: false,
    access: 'signed-in',
    handle: ({ body, clientErrors }) => {
      const source = clientErrorSourceOf(requiredText(body, 'source'));
      const code = errorCodeOf(requiredText(body, 'code'));
      if (!clientErrors.record(source, code)) {
        throw new HttpError(429, 'Too many error reports, try again in a minute');
      }
      return ok({});
    },
  },
];
