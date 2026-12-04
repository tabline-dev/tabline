import {
  createHash,
  createPublicKey,
  type KeyObject,
  randomBytes,
  timingSafeEqual,
  verify,
} from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
  STATUS_CODES,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import { createBoardStore } from './boards.ts';
import { offlinePage } from './offline-page.ts';
import {
  agentPath,
  challengeContext,
  createStreamTable,
  decodeFrame,
  encodeFrame,
  enrollPath,
  type Frame,
  forwardableHeaders,
  type HeaderList,
  isSendableCloseCode,
  type StreamTable,
} from './protocol.ts';

export interface RelayLimits {
  readonly bodyBytes: number;
  readonly streams: number;
  readonly idleMs: number;
  readonly pingMs: number;
  readonly handshakeMs: number;
}

export const defaultRelayLimits: RelayLimits = {
  bodyBytes: 10 * 1024 * 1024,
  streams: 64,
  idleMs: 120_000,
  pingMs: 25_000,
  handshakeMs: 10_000,
};

export interface RelayOptions {
  readonly host: string;
  readonly port: number;
  readonly stateDir: string;
  readonly enrollSecret: string;
  readonly publicHost: string;
  readonly limits?: Partial<RelayLimits>;
}

export interface RunningRelay {
  readonly url: string;
  readonly close: () => Promise<void>;
}

interface RelayStream {
  readonly receive: (frame: Frame) => void;
  readonly abandon: () => void;
}

interface Tunnel {
  readonly socket: WebSocket;
  readonly streams: StreamTable<RelayStream>;
  readonly send: (frame: Frame) => void;
}

const enrollBodyLimit = 64 * 1024;

export const closeCodes = {
  replaced: 4000,
  reenrolled: 4001,
  badSignature: 4003,
  noProof: 4008,
} as const;

export async function startRelay(options: RelayOptions): Promise<RunningRelay> {
  const limits: RelayLimits = { ...defaultRelayLimits, ...options.limits };
  const boards = createBoardStore(options.stateDir);
  const allowedOrigin = `https://${options.publicHost}`;
  const chosenProtocols = new WeakMap<IncomingMessage, string | false>();
  const agents = new WebSocketServer({
    noServer: true,
    maxPayload: limits.bodyBytes + enrollBodyLimit,
  });
  const browsers = new WebSocketServer({
    noServer: true,
    maxPayload: limits.bodyBytes,
    handleProtocols: (_protocols, request) => chosenProtocols.get(request) ?? false,
  });
  const alive = new WeakSet<WebSocket>();
  let tunnel: Tunnel | null = null;
  let lastSeen: Date | null = null;

  const keepAlive = (socket: WebSocket) => {
    alive.add(socket);
    socket.on('pong', () => {
      alive.add(socket);
    });
  };
  const pinger = setInterval(() => {
    for (const socket of [...agents.clients, ...browsers.clients]) {
      if (!alive.has(socket)) {
        socket.terminate();
        continue;
      }
      alive.delete(socket);
      socket.ping();
    }
  }, limits.pingMs);
  pinger.unref();

  const refusesOrigin = (request: IncomingMessage) => {
    const origin = request.headers.origin;
    return origin !== undefined && origin !== allowedOrigin;
  };

  const becomeTunnel = (agent: WebSocket) => {
    const current: Tunnel = {
      socket: agent,
      streams: createStreamTable<RelayStream>(limits.streams),
      send: (frame) => {
        if (agent.readyState === WebSocket.OPEN) agent.send(encodeFrame(frame));
      },
    };
    const previous = tunnel;
    tunnel = current;
    previous?.socket.close(closeCodes.replaced, 'Replaced by a newer tunnel');
    agent.on('message', (data: RawData, isBinary) => {
      let frame: Frame;
      try {
        if (!isBinary) throw new Error('Text after the handshake');
        frame = decodeFrame(bufferOf(data));
      } catch {
        agent.close(1002, 'Malformed frame');
        return;
      }
      current.streams.get(frame.streamId)?.receive(frame);
    });
    agent.on('close', () => {
      if (tunnel === current) tunnel = null;
      lastSeen = new Date();
      for (const stream of current.streams.dropAll()) stream.abandon();
    });
    agent.send(JSON.stringify({ type: 'ready' }));
  };

  const authenticate = (agent: WebSocket, publicKey: KeyObject) => {
    keepAlive(agent);
    agent.on('error', () => {
      agent.terminate();
    });
    const nonce = randomBytes(32).toString('base64');
    const timer = setTimeout(() => {
      agent.close(closeCodes.noProof, 'No proof in time');
    }, limits.handshakeMs);
    agent.on('close', () => {
      clearTimeout(timer);
    });
    agent.once('message', (data: RawData, isBinary) => {
      clearTimeout(timer);
      if (isBinary || !proofMatches(bufferOf(data), nonce, publicKey)) {
        agent.close(closeCodes.badSignature, 'Signature does not match the enrolled board key');
        return;
      }
      becomeTunnel(agent);
    });
    agent.send(JSON.stringify({ type: 'challenge', nonce }));
  };

  const acceptAgent = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const enrolledKey = boards.publicKeyOf(options.publicHost);
    if (enrolledKey === null) {
      rejectUpgrade(socket, 403);
      return;
    }
    const publicKey = createPublicKey(enrolledKey);
    agents.handleUpgrade(request, socket, head, (agent) => {
      authenticate(agent, publicKey);
    });
  };

  const enrollBoard = async (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== 'POST') {
      sendJson(response, 405, { error: 'Enroll with POST' });
      return;
    }
    const body = await readSmallJson(request);
    const secret = body?.['secret'];
    const publicKey = body?.['publicKey'];
    if (typeof secret !== 'string' || !secretsMatch(secret, options.enrollSecret)) {
      sendJson(response, 403, { error: 'Wrong enrollment secret' });
      return;
    }
    const key = typeof publicKey === 'string' ? ed25519KeyOf(publicKey) : null;
    if (key === null) {
      sendJson(response, 400, { error: 'publicKey must be an Ed25519 public key in PEM' });
      return;
    }
    boards.enroll(options.publicHost, key.export({ type: 'spki', format: 'pem' }).toString());
    tunnel?.socket.close(closeCodes.reenrolled, 'The board was enrolled again');
    sendJson(response, 200, { host: options.publicHost });
  };

  const forwardRequest = (current: Tunnel, request: IncomingMessage, response: ServerResponse) => {
    if (Number(request.headers['content-length'] ?? 0) > limits.bodyBytes) {
      request.resume();
      sendText(response, 413, 'Request body is too large');
      return;
    }
    let streamId = 0;
    let settled = false;
    const idle = setTimeout(() => {
      stop(504, 'Idle stream');
    }, limits.idleMs);
    const stop = (status: number, resetReason: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(idle);
      current.streams.drop(streamId);
      if (resetReason !== null) current.send({ kind: 'reset', streamId, reason: resetReason });
      request.resume();
      if (response.headersSent) response.destroy();
      else sendText(response, status, STATUS_CODES[status] ?? 'Error');
    };
    const answered = () => {
      settled = true;
      clearTimeout(idle);
      if (!current.streams.finish(streamId, 'received')) {
        current.streams.drop(streamId);
        current.send({ kind: 'reset', streamId, reason: 'Answered before the body ended' });
        request.resume();
      }
    };
    const stream: RelayStream = {
      receive: (frame) => {
        if (settled) return;
        idle.refresh();
        if (frame.kind === 'response-head' && !response.headersSent) {
          try {
            response.writeHead(frame.head.status, flatHeaders(frame.head.headers));
          } catch {
            stop(502, 'Unusable response head');
          }
          return;
        }
        if (frame.kind === 'data' && response.headersSent) {
          response.write(frame.chunk);
          return;
        }
        if (frame.kind === 'end' && response.headersSent) {
          response.end();
          answered();
          return;
        }
        stop(502, frame.kind === 'reset' ? null : `Unexpected ${frame.kind} frame`);
      },
      abandon: () => {
        stop(502, null);
      },
    };
    const id = current.streams.open(stream);
    if (id === null) {
      clearTimeout(idle);
      request.resume();
      sendText(response, 503, 'The board is busy; try again');
      return;
    }
    streamId = id;
    current.send({
      kind: 'open',
      streamId,
      open: {
        method: request.method ?? 'GET',
        path: request.url ?? '/',
        headers: forwardableHeaders(request.rawHeaders),
        isWebSocket: false,
      },
    });
    let received = 0;
    request.on('data', (chunk: Buffer) => {
      if (settled) return;
      received += chunk.length;
      if (received > limits.bodyBytes) {
        stop(413, 'Request body is too large');
        return;
      }
      idle.refresh();
      current.send({ kind: 'data', streamId, chunk });
    });
    request.on('end', () => {
      if (settled) return;
      current.send({ kind: 'end', streamId });
      current.streams.finish(streamId, 'sent');
    });
    response.on('close', () => {
      if (!response.writableFinished) stop(499, 'The browser went away');
    });
  };

  const forwardUpgrade = (
    current: Tunnel,
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) => {
    let streamId = 0;
    let settled = false;
    let browser: WebSocket | null = null;
    let refusal: { status: number; headers: HeaderList; chunks: Buffer[] } | null = null;
    const waiting = setTimeout(() => {
      fail(504, 'No answer to the WebSocket');
    }, limits.idleMs);
    const settle = () => {
      settled = true;
      clearTimeout(waiting);
      current.streams.drop(streamId);
    };
    const fail = (status: number, resetReason: string | null) => {
      if (settled) return;
      settle();
      if (resetReason !== null) current.send({ kind: 'reset', streamId, reason: resetReason });
      if (browser === null) rejectUpgrade(socket, status);
      else browser.terminate();
    };
    const accept = (protocol: string | false) => {
      clearTimeout(waiting);
      chosenProtocols.set(request, protocol);
      browsers.handleUpgrade(request, socket, head, (client) => {
        browser = client;
        keepAlive(client);
        client.on('error', () => {
          client.terminate();
        });
        client.on('message', (data: RawData, isBinary) => {
          if (!settled) {
            current.send({ kind: 'ws-message', streamId, isBinary, payload: bufferOf(data) });
          }
        });
        client.on('close', (code, reason) => {
          if (settled) return;
          settle();
          current.send({ kind: 'close', streamId, code, reason: reason.toString() });
        });
      });
    };
    const stream: RelayStream = {
      receive: (frame) => {
        if (settled) return;
        if (browser !== null) {
          if (frame.kind === 'ws-message') {
            browser.send(frame.payload, { binary: frame.isBinary });
            return;
          }
          if (frame.kind === 'close') {
            settle();
            closeSocket(browser, frame.code, frame.reason);
            return;
          }
        } else if (frame.kind === 'response-head' && refusal === null) {
          if (frame.head.status === 101) accept(protocolOf(frame.head.headers));
          else refusal = { status: frame.head.status, headers: frame.head.headers, chunks: [] };
          return;
        } else if (frame.kind === 'data' && refusal !== null) {
          refusal.chunks.push(frame.chunk);
          return;
        } else if (frame.kind === 'end' && refusal !== null) {
          settle();
          writeRefusal(socket, refusal.status, refusal.headers, Buffer.concat(refusal.chunks));
          return;
        }
        fail(502, frame.kind === 'reset' ? null : `Unexpected ${frame.kind} frame`);
      },
      abandon: () => {
        fail(502, null);
      },
    };
    const id = current.streams.open(stream);
    if (id === null) {
      clearTimeout(waiting);
      rejectUpgrade(socket, 503);
      return;
    }
    streamId = id;
    socket.on('close', () => {
      if (browser === null) fail(499, 'The browser went away');
    });
    current.send({
      kind: 'open',
      streamId,
      open: {
        method: request.method ?? 'GET',
        path: request.url ?? '/',
        headers: forwardableHeaders(request.rawHeaders),
        isWebSocket: true,
      },
    });
  };

  const server = createServer((request, response) => {
    const path = pathOf(request);
    if (refusesOrigin(request)) {
      request.resume();
      sendText(response, 403, 'Forbidden origin');
      return;
    }
    if (path === enrollPath) {
      enrollBoard(request, response).catch(() => {
        if (response.headersSent) response.destroy();
        else sendJson(response, 400, { error: 'Bad enrollment request' });
      });
      return;
    }
    if (path.startsWith('/_relay/')) {
      request.resume();
      sendText(response, 404, 'Not found');
      return;
    }
    if (tunnel === null) {
      request.resume();
      response.writeHead(503, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      response.end(offlinePage(lastSeen));
      return;
    }
    forwardRequest(tunnel, request, response);
  });
  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => {
      socket.destroy();
    });
    const path = pathOf(request);
    if (refusesOrigin(request)) {
      rejectUpgrade(socket, 403);
      return;
    }
    if (path === agentPath) {
      acceptAgent(request, socket, head);
      return;
    }
    if (path.startsWith('/_relay/')) {
      rejectUpgrade(socket, 404);
      return;
    }
    if (tunnel === null) {
      rejectUpgrade(socket, 503);
      return;
    }
    forwardUpgrade(tunnel, request, socket, head);
  });
  const port = await listen(server, options.host, options.port);
  return {
    url: `http://${options.host}:${String(port)}`,
    close: async () => {
      clearInterval(pinger);
      for (const socket of [...agents.clients, ...browsers.clients]) socket.terminate();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}

function listen(server: Server, host: string, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function pathOf(request: IncomingMessage): string {
  return (request.url ?? '/').split('?')[0] ?? '/';
}

function bufferOf(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

function proofMatches(message: Buffer, nonce: string, publicKey: KeyObject): boolean {
  try {
    const proof: unknown = JSON.parse(message.toString('utf8'));
    if (typeof proof !== 'object' || proof === null || !('signature' in proof)) return false;
    const { signature } = proof;
    if (typeof signature !== 'string') return false;
    return verify(
      null,
      Buffer.from(`${challengeContext}${nonce}`),
      publicKey,
      Buffer.from(signature, 'base64'),
    );
  } catch {
    return false;
  }
}

function secretsMatch(given: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

function ed25519KeyOf(pem: string): KeyObject | null {
  try {
    const key = createPublicKey(pem);
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch {
    return null;
  }
}

function readSmallJson(
  request: IncomingMessage,
): Promise<Readonly<Record<string, unknown>> | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > enrollBodyLimit) {
        request.destroy();
        reject(new Error('Enrollment body is too large'));
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(
          typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Readonly<Record<string, unknown>>)
            : null,
        );
      } catch {
        resolve(null);
      }
    });
    request.on('error', reject);
  });
}

function flatHeaders(headers: HeaderList): string[] {
  return headers.flat();
}

function protocolOf(headers: HeaderList): string | false {
  const chosen = headers.find(([name]) => name.toLowerCase() === 'sec-websocket-protocol');
  return chosen?.[1] ?? false;
}

function closeSocket(socket: WebSocket, code: number, reason: string): void {
  if (isSendableCloseCode(code) && Buffer.byteLength(reason) <= 123) socket.close(code, reason);
  else socket.close();
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function sendText(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  response.end(body);
}

function rejectUpgrade(socket: Duplex, status: number): void {
  writeRefusal(socket, status, [], Buffer.alloc(0));
}

const unsafeHeader = /[\r\n]/;

function writeRefusal(socket: Duplex, status: number, headers: HeaderList, body: Buffer): void {
  const kept = headers.filter(
    ([name, value]) =>
      !unsafeHeader.test(name) &&
      !unsafeHeader.test(value) &&
      !['content-length', 'connection'].includes(name.toLowerCase()),
  );
  const head = [
    `HTTP/1.1 ${String(status)} ${STATUS_CODES[status] ?? 'Error'}`,
    ...kept.map(([name, value]) => `${name}: ${value}`),
    `Content-Length: ${String(body.length)}`,
    'Connection: close',
    '',
    '',
  ].join('\r\n');
  socket.end(Buffer.concat([Buffer.from(head), body]), () => {
    socket.destroy();
  });
}
