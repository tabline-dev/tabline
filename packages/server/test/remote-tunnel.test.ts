import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http';
import { type AddressInfo, connect as connectSocket } from 'node:net';
import { attachmentSizeLimit } from '@tracker/core';
import { decodeFrame } from '@tracker/relay/protocol';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { type RelayLimits, type RunningRelay, startRelay } from '../../relay/src/relay.ts';
import { type Connector, type ConnectorOptions, startConnector } from '../src/connector.ts';
import type { RemoteAdmission } from '../src/remote-admission.ts';
import { tempFolder } from './temp-folder.ts';

const secret = 'tunnel-test-secret-0123456789abcdef';
const publicHost = '127.0.0.1';
const boardToken = 'b'.repeat(64);
const tunnelMark = 'm'.repeat(64);

interface StandInBoard {
  readonly port: number;
  readonly seen: IncomingMessage[];
  readonly bigAnswerClosed: Promise<void>;
}

async function startStandInBoard(): Promise<StandInBoard> {
  const seen: IncomingMessage[] = [];
  let bigAnswerWasClosed = () => undefined as unknown;
  const bigAnswerClosed = new Promise<void>((resolve) => {
    bigAnswerWasClosed = resolve;
  });
  const server = createServer((request, response) => {
    seen.push(request);
    if (request.url === '/stuck-upload') {
      request.pause();
      return;
    }
    if (request.url === '/big') {
      response.writeHead(200, { 'content-type': 'application/octet-stream' });
      const chunk = Buffer.alloc(256 * 1024, 1);
      const pump = () => {
        while (!response.destroyed && response.write(chunk));
      };
      response.on('drain', pump);
      response.on('close', () => bigAnswerWasClosed());
      pump();
      return;
    }
    if (request.url === '/slow-upload') {
      request.pause();
      let received = 0;
      const digest = createHash('sha256');
      setTimeout(() => {
        request.on('data', (chunk: Buffer) => {
          received += chunk.length;
          digest.update(chunk);
        });
        request.on('end', () => {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ received, sha256: digest.digest('hex') }));
        });
        request.resume();
      }, 500);
      return;
    }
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
          mark: request.headers['x-tabline-tunnel'] ?? null,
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
  return { port, seen, bigAnswerClosed };
}

function listenOnLoopback(server: Server, port = 0): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

async function startTestRelay(
  stateDir: string,
  port = 0,
  limits: Partial<RelayLimits> = {},
): Promise<RunningRelay> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const relay = await startRelay({
        host: '127.0.0.1',
        port,
        stateDir,
        enrollSecret: secret,
        publicHost,
        limits,
      });
      onTestFinished(() => relay.close());
      return relay;
    } catch (error) {
      const taken = error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
      if (!taken || attempt >= 50) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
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
  admits: RemoteAdmission = () => true,
  extra: Partial<ConnectorOptions> = {},
): Connector {
  const connector = startConnector({
    relayUrl,
    privateKey,
    boardPort,
    boardToken,
    tunnelMark,
    admitsRemote: admits,
    backoff: { firstMs: 20, maxMs: 100 },
    ...extra,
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

async function tunnelThroughRelay(
  admits: RemoteAdmission = () => true,
  limits: Partial<RelayLimits> = {},
  extra: Partial<ConnectorOptions> = {},
) {
  const stateDir = tempFolder('tabline-relay-state-');
  const relay = await startTestRelay(stateDir, 0, limits);
  const board = await startStandInBoard();
  const key = newBoardKey();
  await enroll(relay, key.publicKey);
  const connector = connect(relay.url, key.privateKey, board.port, admits, extra);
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

function rawExchange(port: number, request: string | Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connectSocket(port, '127.0.0.1');
    let reply = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      reply += chunk;
    });
    socket.on('end', () => {
      resolve(reply);
    });
    socket.on('error', reject);
    socket.write(request);
  });
}

describe('remote access through the relay', () => {
  it('keeps a smuggled request inside the body of the request that carried it', async () => {
    const { relay, board } = await tunnelThroughRelay();
    const inner = [
      'GET /api/secret HTTP/1.1',
      `Host: 127.0.0.1:${String(board.port)}`,
      `Authorization: Bearer ${boardToken}`,
      '',
      '',
    ].join('\r\n');
    const reply = await rawExchange(
      Number(new URL(relay.url).port),
      [
        'GET /outer HTTP/1.1',
        `Host: ${publicHost}`,
        'Transfer-Encoding: chunked',
        'Connection: close',
        '',
        Buffer.byteLength(inner).toString(16),
        inner,
        '0',
        '',
        '',
      ].join('\r\n'),
    );
    expect(reply).toMatch(/^HTTP\/1\.1 200/);
    expect(reply).toContain(JSON.stringify(inner).slice(1, -1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(board.seen.map((request) => request.url)).toEqual(['/outer']);
    expect(board.seen.every((request) => request.headers.authorization === undefined)).toBe(true);
  });

  it('marks tunnelled requests with its own mark and drops a mark the browser sent', async () => {
    const { relay } = await tunnelThroughRelay();
    const response = await fetch(`${relay.url}/api/cards`, {
      headers: { 'x-tabline-tunnel': 'forged' },
    });
    expect(await response.json()).toMatchObject({ mark: tunnelMark });
  });

  it('keeps repeated cookie headers on a WebSocket', async () => {
    const { relay, board } = await tunnelThroughRelay();
    await new Promise<void>((resolve, reject) => {
      const outgoing = httpRequest({
        host: '127.0.0.1',
        port: Number(new URL(relay.url).port),
        path: '/events',
        headers: [
          'Connection',
          'Upgrade',
          'Upgrade',
          'websocket',
          'Sec-WebSocket-Version',
          '13',
          'Sec-WebSocket-Key',
          randomBytes(16).toString('base64'),
          'Cookie',
          'a=1',
          'Cookie',
          'b=2',
        ],
      });
      outgoing.on('upgrade', (_response, socket) => {
        socket.destroy();
        resolve();
      });
      outgoing.on('error', reject);
      outgoing.end();
    });
    const last = board.seen.at(-1);
    expect(last?.headers.cookie).toBe('a=1; b=2');
    expect(last?.headers['x-tabline-tunnel']).toBe(tunnelMark);
  });

  it('answers 400 to a request target the board could not parse and keeps the tunnel', async () => {
    const { relay, board, connector } = await tunnelThroughRelay();
    const port = Number(new URL(relay.url).port);
    for (const target of ['//[', '*', 'http://evil.example/api/cards']) {
      const reply = await rawExchange(
        port,
        `GET ${target} HTTP/1.1\r\nHost: ${publicHost}\r\nConnection: close\r\n\r\n`,
      );
      expect(reply).toMatch(/^HTTP\/1\.1 400/);
    }
    expect(board.seen).toEqual([]);
    expect(connector.state().tunnel).toBe('connected');
    expect((await fetch(`${relay.url}/api/cards`)).status).toBe(200);
  });

  it('gives up on a stream whose browser does not read and keeps the tunnel', async () => {
    const { relay, board, connector } = await tunnelThroughRelay(() => true, {
      streamBufferBytes: 256 * 1024,
    });
    const client = connectSocket(Number(new URL(relay.url).port), '127.0.0.1');
    onTestFinished(() => {
      client.destroy();
    });
    client.pause();
    client.write(`GET /big HTTP/1.1\r\nHost: ${publicHost}\r\n\r\n`);
    await board.bigAnswerClosed;
    expect(connector.state().tunnel).toBe('connected');
    expect((await fetch(`${relay.url}/api/cards`)).status).toBe(200);
  });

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
      mark: tunnelMark,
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

  it('streams a 25 MB upload intact to a board that is slow to start reading', async () => {
    const { relay, connector } = await tunnelThroughRelay();
    const upload = randomBytes(attachmentSizeLimit);
    const response = await fetch(`${relay.url}/slow-upload`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: upload,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      received: attachmentSizeLimit,
      sha256: createHash('sha256').update(upload).digest('hex'),
    });
    expect(connector.state().tunnel).toBe('connected');
  });

  it('resets only the upload of a board that stopped reading and keeps the tunnel serving', async () => {
    const { relay, connector } = await tunnelThroughRelay(
      () => true,
      { pingMs: 600 },
      { streamHoldMs: 400 },
    );
    const states: string[] = [];
    const watch = setInterval(() => {
      states.push(connector.state().tunnel);
    }, 20);
    onTestFinished(() => {
      clearInterval(watch);
    });
    const stuck = fetch(`${relay.url}/stuck-upload`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: Buffer.alloc(attachmentSizeLimit, 5),
    }).then(
      (response) => response.status,
      () => 'failed',
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    const socket = await openSocket(socketUrl(relay, '/events'));
    const echoed = new Promise<string>((resolve) => {
      socket.once('message', (data: Buffer) => {
        resolve(data.toString());
      });
    });
    socket.send('still here');
    const other = await fetch(`${relay.url}/api/cards`);
    expect(other.status).toBe(200);
    expect(await echoed).toBe('echo still here');
    expect([502, 'failed']).toContain(await stuck);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(new Set(states)).toEqual(new Set(['connected']));
    expect((await fetch(`${relay.url}/api/cards`)).status).toBe(200);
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
    const relay = await startTestRelay(tempFolder('tabline-relay-state-'));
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
    const relay = await startTestRelay(tempFolder('tabline-relay-state-'));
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

  it('says which host name to connect by when the relay serves another one', async () => {
    const relay = await startRelay({
      host: '127.0.0.1',
      port: 0,
      stateDir: tempFolder('tabline-relay-state-'),
      enrollSecret: secret,
      publicHost: 'tracker.example',
    });
    onTestFinished(() => relay.close());
    const board = await startStandInBoard();
    const key = newBoardKey();
    await enroll(relay, key.publicKey);
    const connector = connect(relay.url, key.privateKey, board.port);
    await vi.waitFor(() => {
      expect(connector.state()).toEqual({
        tunnel: 'reconnecting',
        lastError:
          'The relay serves tracker.example, but this board reaches it as 127.0.0.1; run tabline remote connect https://tracker.example',
      });
    });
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

  it('refuses a request without credentials and answers a token it does not know as unpaired', async () => {
    const { relay, board } = await tunnelThroughRelay(() => false);
    const response = await fetch(`${relay.url}/api/cards`);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Remote access needs a paired device' });
    const unknown = await fetch(`${relay.url}/api/cards`, {
      headers: { authorization: 'Bearer unknown-device' },
    });
    expect(unknown.status).toBe(401);
    expect(await unknown.json()).toEqual({
      error: 'This device is not paired with the board any more',
      reason: 'device-not-paired',
    });
    expect(await refusalStatus(socketUrl(relay, '/events'))).toBe(403);
    expect(await refusalStatus(socketUrl(relay, '/events?token=unknown-device'))).toBe(401);
    expect(board.seen).toEqual([]);
  });
});

describe('the connector facing a misbehaving relay', () => {
  it('answers 400 on the stream of a request it cannot parse and keeps serving others', async () => {
    const board = await startStandInBoard();
    const relayServer = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ nonce: 'any' }));
    });
    const agents = new WebSocketServer({ server: relayServer });
    const relayPort = await listenOnLoopback(relayServer);
    onTestFinished(async () => {
      for (const client of agents.clients) client.terminate();
      relayServer.closeAllConnections();
      await new Promise((resolve) => relayServer.close(resolve));
    });
    const agentSocket = new Promise<WebSocket>((resolve) => {
      agents.once('connection', resolve);
    });
    const connector = connect(
      `http://127.0.0.1:${String(relayPort)}`,
      newBoardKey().privateKey,
      board.port,
    );
    await connected(connector);
    const agent = await agentSocket;
    const heads = new Map<number, number>();
    agent.on('message', (data: Buffer) => {
      const frame = decodeFrame(data);
      if (frame.kind === 'response-head') heads.set(frame.streamId, frame.head.status);
    });
    const openWith = (streamId: number, payload: string) =>
      Buffer.concat([Buffer.from([0, 0, 0, streamId, 1]), Buffer.from(payload)]);
    const request = (path: string) =>
      JSON.stringify({ method: 'GET', path, headers: [], isWebSocket: false });
    agent.send(openWith(1, request('//[')));
    agent.send(openWith(2, request('*')));
    agent.send(openWith(3, '{not json'));
    agent.send(openWith(4, request('/api/cards')));
    agent.send(Buffer.from([0, 0, 0, 4, 3]));
    await vi.waitFor(() => {
      expect(Object.fromEntries(heads)).toEqual({ 1: 400, 2: 400, 3: 400, 4: 200 });
    });
    expect(connector.state().tunnel).toBe('connected');
    expect(board.seen.map((seen) => seen.url)).toEqual(['/api/cards']);
  });
});
