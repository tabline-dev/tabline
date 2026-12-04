import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { tunnelMarkHeader } from './tunnel-mark.ts';

export type DeviceLookup = (token: string) => number | null;

export interface Guard {
  readonly hosts: ReadonlySet<string>;
  readonly origins: ReadonlySet<string>;
  readonly token: string;
  readonly tunnelMark: string;
  readonly deviceOfToken: DeviceLookup;
}

export function createGuard(
  address: string,
  port: number,
  token: string,
  extraOrigins: readonly string[],
  tunnelMark: string,
  deviceOfToken: DeviceLookup = () => null,
): Guard {
  const hosts = [`${address}:${String(port)}`, `localhost:${String(port)}`];
  return {
    hosts: new Set(hosts),
    origins: new Set([...hosts.map((host) => `http://${host}`), ...extraOrigins]),
    token,
    tunnelMark,
    deviceOfToken,
  };
}

export type Requester =
  | { readonly kind: 'refused' }
  | { readonly kind: 'local'; readonly signedIn: boolean }
  | { readonly kind: 'remote'; readonly deviceId: number | null };

export function requesterOf(
  guard: Guard,
  request: IncomingMessage,
  allowQueryToken: boolean,
): Requester {
  if (!guard.hosts.has(request.headers.host ?? '')) return { kind: 'refused' };
  const origin = request.headers.origin;
  if (origin !== undefined && !guard.origins.has(origin)) return { kind: 'refused' };
  const mark = request.headers[tunnelMarkHeader];
  const presented = presentedToken(request, allowQueryToken);
  if (mark === undefined) {
    return { kind: 'local', signedIn: tokensMatch(presented, guard.token) };
  }
  if (typeof mark !== 'string' || !tokensMatch(mark, guard.tunnelMark)) return { kind: 'refused' };
  return {
    kind: 'remote',
    deviceId: presented === null ? null : guard.deviceOfToken(presented),
  };
}

function presentedToken(request: IncomingMessage, allowQuery: boolean): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ') === true) return header.slice('Bearer '.length);
  return allowQuery ? queryToken(request) : null;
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
