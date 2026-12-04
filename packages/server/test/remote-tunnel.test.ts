import { generateKeyPairSync } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { type RunningRelay, startRelay } from '../../relay/src/relay.ts';
import { type Connector, startConnector } from '../src/connector.ts';
import { admitsRemote } from '../src/remote-admission.ts';
import { tempFolder } from './temp-folder.ts';

const secret = 'tunnel-test-secret';
const publicHost = 'relay.test';
const boardToken = 'b'.repeat(64);

interface StandInBoard {
  readonly port: number;
  readonly seen: IncomingMessage[];
}

async function startStandInBoard(): Promise<StandInBoard> {
  const seen: IncomingMessage[] = [];
  const server = createServer((request, response) => {
    seen.push(request);
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      response.writeHead(request.method === 'POST' ? 201 : 200, {
        'content-type': 'application/json',
      });
      response.end(
        JSON.stringify({
          method: request.method,
          path: request.url,
          host: request.headers.host,
          origin: request.headers.origin ?? null,
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    });
  });
  const sockets = new WebSocketServer({
    server,
    verifyClient: ({ req }: { req: IncomingMessage }) => req.url?.startsWith('/refused') !== true,
  });
  sockets.on('connection', (socket, request) => {
    seen.push(request);
    socket.on('message', (data: Buffer, isBinary) => {
      socket.send(isBinary ? data : `echo ${data.toString()}`, { binary: isBinary });
    });
  });
  const port = await listenOnLoopback(server);
  onTestFinished(async () => {
    for (const client of sockets.clients) client.terminate();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  return { port, seen };
}

function listenOnLoopback(server: Server, port = 0): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

async function startTestRelay(stateDir: string, port = 0): Promise<RunningRelay> {
  const relay = await startRelay({
    host: '127.0.0.1',
    port,
    stateDir,
    enrollSecret: secret,
    publicHost,
  });
  onTestFinished(() => relay.close());
  return relay;
}

function newBoardKey() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
}

async function enroll(relay: RunningRelay, publicKey: string): Promise<void> {
  const response = await fetch(`${relay.url}/_relay/enroll`, {
    method: 'POST',
    body: JSON.stringify({ secret, publicKey }),
  });
  expect(response.status).toBe(200);
}

function connect(
  relayUrl: string,
  privateKey: string,
  boardPort: number,
  admits: typeof admitsRemote = () => true,
): Connector {
  const connector = startConnector({
    relayUrl,
    privateKey,
    boardPort,
    boardToken,
    admitsRemote: admits,
    backoff: { firstMs: 20, maxMs: 100 },
  });
  onTestFinished(() => connector.stop());
  return connector;
}

async function connected(connector: Connector): Promise<void> {
  await vi.waitFor(
    () => {
      expect(connector.state().tunnel).toBe('connected');
    },
    { timeout: 5000, interval: 10 },
  );
}

async function tunnelThroughRelay(admits: typeof admitsRemote = () => true) {
  const stateDir = tempFolder('trk-relay-state-');
  const relay = await startTestRelay(stateDir);
  const board = await startStandInBoard();
  const key = newBoardKey();
  await enroll(relay, key.publicKey);
  const connector = connect(relay.url, key.privateKey, board.port, admits);
  await connected(connector);
  return { relay, board, key, connector, stateDir };
}

function socketUrl(relay: RunningRelay, path: string): string {
  return `${relay.url.replace('http', 'ws')}${path}`;
}

function openSocket(url: string, headers: Record<string, string> = {}): Promise<WebSocket> {
  const socket = new WebSocket(url, { headers });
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

function refusalStatus(url: string): Promise<number> {
  return new Promise((resolve) => {
    const socket = new WebSocket(url);
    socket.on('unexpected-response', (_request, response) => {
      resolve(response.statusCode ?? 0);
    });
    socket.on('error', () => undefined);
  });
}

describe('remote access through the relay', () => {
  it('forwards a GET to the board listener with the loopback host and without the origin', async () => {
    const { relay, board } = await tunnelThroughRelay();
    const response = await fetch(`${relay.url}/api/cards?space=2`, {
      headers: { origin: `https://${publicHost}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      method: 'GET',
      path: '/api/cards?space=2',
      host: `127.0.0.1:${String(board.port)}`,
      origin: null,
      body: '',
    });
  });

  it('forwards a POST body and the board status', async () => {
    const { relay } = await tunnelThroughRelay();
    const response = await fetch(`${relay.url}/api/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'From the phone' }),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ title: 'From the phone' }),
    });
  });

  it('carries a WebSocket both ways', async () => {
    const { relay } = await tunnelThroughRelay();
    const socket = await openSocket(socketUrl(relay, '/events'));
    const reply = new Promise<string>((resolve) => {
      socket.once('message', (data: Buffer) => {
        resolve(data.toString());
      });
    });
    socket.send('hello');
    expect(await reply).toBe('echo hello');
    const binary = new Promise<Buffer>((resolve) => {
      socket.once('message', (data: Buffer) => {
        resolve(data);
      });
    });
    socket.send(Buffer.from([1, 2, 3]));
    expect([...(await binary)]).toEqual([1, 2, 3]);
  });

  it('passes on the board refusing a WebSocket', async () => {
    const { relay } = await tunnelThroughRelay();
    expect(await refusalStatus(socketUrl(relay, '/refused'))).toBe(401);
  });

  it('answers 502 while the board listener does not answer', async () => {
    const relay = await startTestRelay(tempFolder('trk-relay-state-'));
    const board = await startStandInBoard();
    const key = newBoardKey();
    await enroll(relay, key.publicKey);
    const vacated = await new Promise<number>((resolve) => {
      const probe = createServer();
      probe.listen(0, '127.0.0.1', () => {
        const { port } = probe.address() as AddressInfo;
        probe.close(() => {
          resolve(port);
        });
      });
    });
    await connected(connect(relay.url, key.privateKey, vacated));
    expect((await fetch(`${relay.url}/api/cards`)).status).toBe(502);
    expect(await refusalStatus(socketUrl(relay, '/events'))).toBe(502);
    expect(board.seen).toEqual([]);
  });

  it('shows the offline page once the board stops its tunnel', async () => {
    const { relay, connector } = await tunnelThroughRelay();
    await connector.stop();
    expect(connector.state().tunnel).toBe('off');
    await vi.waitFor(async () => {
      const response = await fetch(`${relay.url}/`);
      expect(response.status).toBe(503);
      expect(await response.text()).toContain('The board is offline');
    });
  });

  it('refuses a browser request from another origin before it reaches the board', async () => {
    const { relay, board } = await tunnelThroughRelay();
    const response = await fetch(`${relay.url}/api/cards`, {
      headers: { origin: 'https://evil.example' },
    });
    expect(response.status).toBe(403);
    expect(board.seen).toEqual([]);
  });

  it('keeps retrying and reports the refusal when its key does not match the enrolled one', async () => {
    const relay = await startTestRelay(tempFolder('trk-relay-state-'));
    const board = await startStandInBoard();
    await enroll(relay, newBoardKey().publicKey);
    const connector = connect(relay.url, newBoardKey().privateKey, board.port);
    await vi.waitFor(() => {
      expect(connector.state()).toEqual({
        tunnel: 'reconnecting',
        lastError: expect.stringMatching(/signature/i) as unknown,
      });
    });
    expect((await fetch(`${relay.url}/`)).status).toBe(503);
  });

  it('reconnects after the relay restarts', async () => {
    const { relay, connector, stateDir } = await tunnelThroughRelay();
    const port = Number(new URL(relay.url).port);
    await relay.close();
    await vi.waitFor(() => {
      expect(connector.state().tunnel).toBe('reconnecting');
    });
    const restarted = await startTestRelay(stateDir, port);
    await connected(connector);
    expect((await fetch(`${restarted.url}/api/cards`)).status).toBe(200);
  });

  it('refuses a request carrying the board token even when the device check would admit it', async () => {
    const { relay, board } = await tunnelThroughRelay();
    const response = await fetch(`${relay.url}/api/cards`, {
      headers: { authorization: `Bearer ${boardToken}` },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Remote access needs a paired device' });
    expect(await refusalStatus(socketUrl(relay, `/events?token=${boardToken}`))).toBe(403);
    expect(board.seen).toEqual([]);
  });

  it('refuses every request until devices can be paired', async () => {
    const { relay, board } = await tunnelThroughRelay(admitsRemote);
    const response = await fetch(`${relay.url}/api/cards`);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Remote access needs a paired device' });
    expect(await refusalStatus(socketUrl(relay, '/events'))).toBe(403);
    expect(board.seen).toEqual([]);
  });
});
