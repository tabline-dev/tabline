import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { tunnelMarkHeader } from './tunnel-mark.ts';

export interface Guard {
  readonly hosts: ReadonlySet<string>;
  readonly origins: ReadonlySet<string>;
  readonly token: string;
  readonly tunnelMark: string;
}

export function createGuard(
  address: string,
  port: number,
  token: string,
  extraOrigins: readonly string[],
  tunnelMark: string,
): Guard {
  const hosts = [`${address}:${String(port)}`, `localhost:${String(port)}`];
  return {
    hosts: new Set(hosts),
    origins: new Set([...hosts.map((host) => `http://${host}`), ...extraOrigins]),
    token,
    tunnelMark,
  };
}

export type Refusal = 'forbidden' | 'unauthorized' | null;

export type TokenSource = 'none' | 'credentials' | 'credentials-or-query';

export function refusalOf(guard: Guard, request: IncomingMessage, accepts: TokenSource): Refusal {
  if (!guard.hosts.has(request.headers.host ?? '')) return 'forbidden';
  const origin = request.headers.origin;
  if (origin !== undefined && !guard.origins.has(origin)) return 'forbidden';
  const mark = request.headers[tunnelMarkHeader];
  const tunnelled = mark !== undefined;
  if (tunnelled && (typeof mark !== 'string' || !tokensMatch(mark, guard.tunnelMark))) {
    return 'forbidden';
  }
  if (
    accepts !== 'none' &&
    (tunnelled || !hasCredentials(guard, request, accepts === 'credentials-or-query'))
  ) {
    return 'unauthorized';
  }
  return null;
}

function hasCredentials(guard: Guard, request: IncomingMessage, allowQuery: boolean): boolean {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ') === true) {
    return tokensMatch(header.slice('Bearer '.length), guard.token);
  }
  return allowQuery && tokensMatch(queryToken(request), guard.token);
}

function queryToken(request: IncomingMessage): string | null {
  try {
    return new URL(request.url ?? '/', 'http://localhost').searchParams.get('token');
  } catch {
    return null;
  }
}

function tokensMatch(presented: string | null, expected: string): boolean {
  if (presented === null || presented === '') return false;
  const given = Buffer.from(presented);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
