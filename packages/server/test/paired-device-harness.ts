import type { PairingLink } from '@tracker/core/types';
import { expect, onTestFinished } from 'vitest';
import { WebSocket } from 'ws';
import type { RunningRelay } from '../../relay/src/relay.ts';
import { startTestServer, type TestServer, type TestServerOptions, tempHome } from './harness.ts';
import { configureRemote, enrolledRelay, tunnelOf } from './relay-harness.ts';

export interface PairedBoard {
  readonly board: TestServer;
  readonly relay: RunningRelay;
}

export async function boardBehindRelay(options: TestServerOptions = {}): Promise<PairedBoard> {
  const { relay, privateKey } = await enrolledRelay();
  const home = tempHome();
  configureRemote(home, relay.url, privateKey);
  const board = await startTestServer({ ...options, home });
  await tunnelOf(board, 'connected');
  return { board, relay };
}

export async function pairingLink(board: TestServer, profile?: unknown): Promise<PairingLink> {
  const { status, body } = await board.api('POST', '/api/remote/pairing', profile);
  expect(status).toBe(200);
  return body as PairingLink;
}

export function claim(
  relay: RunningRelay,
  code: string,
  name = 'iPhone Safari',
): Promise<Response> {
  return fetch(`${relay.url}/api/remote/claim`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, name }),
  });
}

export async function pairDevice(
  paired: PairedBoard,
  name = 'iPhone Safari',
  profile?: unknown,
): Promise<string> {
  const { code } = await pairingLink(paired.board, profile);
  const response = await claim(paired.relay, code, name);
  expect(response.status).toBe(200);
  const { token } = (await response.json()) as { token: string };
  return token;
}

export function remoteFetch(
  relay: RunningRelay,
  path: string,
  token: string | null,
  init: RequestInit = {},
): Promise<Response> {
  return fetch(`${relay.url}${path}`, {
    ...init,
    headers: {
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
  });
}

export function socketUrl(relay: RunningRelay, path: string): string {
  return `${relay.url.replace('http', 'ws')}${path}`;
}

export function openSocket(url: string): Promise<WebSocket> {
  const socket = new WebSocket(url);
  onTestFinished(() => {
    socket.terminate();
  });
  return new Promise((resolve, reject) => {
    socket.once('open', () => {
      resolve(socket);
    });
    socket.once('error', reject);
  });
}

export function refusalStatus(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.once('unexpected-response', (_request, response) => {
      resolve(response.statusCode ?? 0);
      socket.terminate();
    });
    socket.once('open', () => {
      socket.terminate();
      reject(new Error(`${url} was opened`));
    });
    socket.once('error', () => undefined);
  });
}
