import { createHash, createPublicKey, type KeyObject, timingSafeEqual, verify } from 'node:crypto';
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
import { createChallengeBook } from './challenges.ts';
import { createEnrollThrottle } from './enroll-throttle.ts';
import { offlinePage } from './offline-page.ts';
import {
  agentPath,
  bufferOf,
  challengeMessage,
  challengePath,
  createStreamTable,
  decodeFrame,
  encodeFrame,
  enrollPath,
  type Frame,
  forwardableHeaders,
  type HeaderList,
  healthPath,
  isOriginFormTarget,
  isSendableCloseCode,
  maxFramePayload,
  maxTunnelMessage,
  nonceHeader,
  type StreamTable,
  signatureHeader,
  TunnelProtocolError,
  verifyPath,
  whenDrained,
} from './protocol.ts';
import { RelaySettingInvalid, requireStrongSecret } from './relay-options.ts';

export interface RelayLimits {
  readonly bodyBytes: number;
  readonly streams: number;
  readonly idleMs: number;
  readonly pingMs: number;
  readonly challengeMs: number;
  readonly flushMs: number;
  readonly streamBufferBytes: number;
  readonly tunnelHighWaterBytes: number;
  readonly tunnelBufferBytes: number;
  readonly enrollAttemptsPerAddress: number;
  readonly enrollAttemptsTotal: number;
  readonly enrollWindowMs: number;
}

export const defaultRelayLimits: RelayLimits = {
  bodyBytes: 10 * 1024 * 1024,
  streams: 64,
  idleMs: 120_000,
  pingMs: 25_000,
  challengeMs: 60_000,
  flushMs: 30_000,
  streamBufferBytes: 512 * 1024,
  tunnelHighWaterBytes: 1024 * 1024,
  tunnelBufferBytes: 8 * 1024 * 1024,
  enrollAttemptsPerAddress: 5,
  enrollAttemptsTotal: 30,
  enrollWindowMs: 15 * 60_000,
};

export interface RelayOptions {
  readonly host: string;
  readonly port: number;
  readonly stateDir: string;
  readonly enrollSecret: string;
  readonly publicHost: string;
  readonly limits?: Partial<RelayLimits>;
  readonly version?: string;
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
  readonly send: (frame: Frame) => boolean;
  readonly congested: () => boolean;
}

export const closeCodes = {
  replaced: 4000,
  reenrolled: 4001,
} as const;

const smallBodyLimit = 64 * 1024;
const forwardingHeaders: ReadonlySet<string> = new Set([
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-forwarded-port',
  'x-real-ip',
]);
const loopbackAddresses: ReadonlySet<string> = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const noWait = (): void => undefined;

export async function startRelay(options: RelayOptions): Promise<RunningRelay> {
  const limits: RelayLimits = { ...defaultRelayLimits, ...options.limits };
  requireStrongSecret(options.enrollSecret);
  const boards = createBoardStore(options.stateDir);
  try {
    boards.check();
  } catch (error) {
    throw new RelaySettingInvalid(error instanceof Error ? error.message : String(error));
  }
  const throttle = createEnrollThrottle(limits);
  const allowedOrigin = `https://${options.publicHost}`;
  const chosenProtocols = new WeakMap<IncomingMessage, string | false>();
  const challenges = createChallengeBook(limits.challengeMs);
  const agents = new WebSocketServer({ noServer: true, maxPayload: maxTunnelMessage });
  const browsers = new WebSocketServer({
    noServer: true,
    maxPayload: maxFramePayload,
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

  const clientAddressOf = (request: IncomingMessage): string => {
    const remote = request.socket.remoteAddress ?? 'unknown';
    const realIp = request.headers['x-real-ip'];
    return loopbackAddresses.has(remote) && typeof realIp === 'string' && realIp !== ''
      ? realIp
      : remote;
  };

  const relayedHeaders = (request: IncomingMessage): HeaderList => [
    ...forwardableHeaders(request.rawHeaders).filter(
      ([name]) => !forwardingHeaders.has(name.toLowerCase()),
    ),
    ['x-forwarded-for', clientAddressOf(request)],
    ['x-forwarded-proto', 'https'],
    ['x-forwarded-host', options.publicHost],
  ];

  const becomeTunnel = (agent: WebSocket) => {
    keepAlive(agent);
    agent.on('error', () => {
      agent.terminate();
    });
    const current: Tunnel = {
      socket: agent,
      streams: createStreamTable<RelayStream>(limits.streams),
      send: (frame) => {
        if (agent.readyState !== WebSocket.OPEN) return false;
        const carriesPayload = frame.kind === 'data' || frame.kind === 'ws-message';
        if (carriesPayload && agent.bufferedAmount > limits.tunnelBufferBytes) return false;
        agent.send(encodeFrame(frame));
        return true;
      },
      congested: () => agent.bufferedAmount > limits.tunnelHighWaterBytes,
    };
    const previous = tunnel;
    tunnel = current;
    previous?.socket.close(closeCodes.replaced, 'Replaced by a newer tunnel');
    agent.on('message', (data: RawData, isBinary) => {
      if (!isBinary) {
        agent.close(1003, 'Frames are binary');
        return;
      }
      let frame: Frame;
      try {
        frame = decodeFrame(bufferOf(data));
      } catch (error) {
        const streamId = error instanceof TunnelProtocolError ? error.streamId : null;
        if (streamId === null) {
          agent.close(1002, 'Malformed frame');
          return;
        }
        current.streams.drop(streamId)?.abandon();
        current.send({ kind: 'reset', streamId, reason: 'Malformed frame' });
        return;
      }
      try {
        current.streams.get(frame.streamId)?.receive(frame);
      } catch {
        current.streams.drop(frame.streamId)?.abandon();
        current.send({ kind: 'reset', streamId: frame.streamId, reason: 'The stream failed' });
      }
    });
    agent.on('close', () => {
      if (tunnel === current) tunnel = null;
      lastSeen = new Date();
      for (const stream of current.streams.dropAll()) stream.abandon();
    });
  };

  const issueChallenge = (response: ServerResponse) => {
    sendJson(response, 200, { nonce: challenges.issue(), host: options.publicHost });
  };

  const acceptAgent = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    let enrolledKey: string | null;
    try {
      enrolledKey = boards.publicKeyOf(options.publicHost);
    } catch {
      refuse(socket, 503, 'The board list is unreadable');
      return;
    }
    if (enrolledKey === null) {
      refuse(socket, 403, 'No board is enrolled');
      return;
    }
    const nonce = request.headers[nonceHeader];
    const signature = request.headers[signatureHeader];
    if (typeof nonce !== 'string' || typeof signature !== 'string') {
      refuse(socket, 401, `Ask ${challengePath} for a fresh challenge first`);
      return;
    }
    const redemption = challenges.redeem(nonce, () =>
      signatureMatches(options.publicHost, nonce, signature, enrolledKey),
    );
    if (redemption === 'unknown') {
      refuse(socket, 401, `Ask ${challengePath} for a fresh challenge first`);
      return;
    }
    if (redemption === 'bad-proof') {
      refuse(
        socket,
        403,
        `Signature does not match the board key enrolled for ${options.publicHost}`,
      );
      return;
    }
    agents.handleUpgrade(request, socket, head, becomeTunnel);
  };

  const verifyBoard = (request: IncomingMessage, response: ServerResponse) => {
    const nonce = request.headers[nonceHeader];
    const signature = request.headers[signatureHeader];
    if (typeof nonce !== 'string' || typeof signature !== 'string') {
      sendJson(response, 401, { error: `Ask ${challengePath} for a fresh challenge first` });
      return;
    }
    let enrolledKey: string | null;
    try {
      enrolledKey = boards.publicKeyOf(options.publicHost);
    } catch {
      sendJson(response, 503, { error: 'The board list is unreadable' });
      return;
    }
    const redemption = challenges.redeem(
      nonce,
      () =>
        enrolledKey !== null && signatureMatches(options.publicHost, nonce, signature, enrolledKey),
    );
    if (redemption === 'unknown') {
      sendJson(response, 401, { error: `Ask ${challengePath} for a fresh challenge first` });
      return;
    }
    if (redemption === 'bad-proof') {
      sendJson(response, 403, {
        error: `This board key is not enrolled for ${options.publicHost}`,
      });
      return;
    }
    response.writeHead(204, { 'cache-control': 'no-store' });
    response.end();
  };

  const enrollBoard = async (request: IncomingMessage, response: ServerResponse) => {
    if (request.method !== 'POST') {
      request.resume();
      sendJson(response, 405, { error: 'Enroll with POST' });
      return;
    }
    const address = clientAddressOf(request);
    if (!throttle.admits(address)) {
      request.resume();
      sendJson(response, 429, { error: 'Too many enrollment attempts; try again later' });
      return;
    }
    const body = await readSmallJson(request);
    const secret = body?.['secret'];
    const publicKey = body?.['publicKey'];
    if (typeof secret !== 'string' || !secretsMatch(secret, options.enrollSecret)) {
      throttle.recordFailure(address);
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
    let answered = false;
    let stopWaiting = noWait;
    const idle = setTimeout(() => {
      stop(504, 'Idle stream');
    }, limits.idleMs);
    const stop = (status: number, resetReason: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(idle);
      stopWaiting();
      current.streams.drop(streamId);
      if (resetReason !== null) current.send({ kind: 'reset', streamId, reason: resetReason });
      request.resume();
      if (response.headersSent) response.destroy();
      else sendText(response, status, STATUS_CODES[status] ?? 'Error');
    };
    const watchFlush = () => {
      let pending = response.writableLength;
      const flush = setInterval(() => {
        const left = response.writableLength;
        if (settled || response.writableFinished) {
          clearInterval(flush);
          return;
        }
        if (left >= pending) {
          clearInterval(flush);
          stop(502, 'The browser stopped reading');
          return;
        }
        pending = left;
      }, limits.flushMs);
      response.once('close', () => {
        clearInterval(flush);
      });
    };
    const stream: RelayStream = {
      receive: (frame) => {
        if (settled || answered) return;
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
          if (response.writableLength > limits.streamBufferBytes) {
            stop(502, 'The browser is not reading');
          }
          return;
        }
        if (frame.kind === 'end' && response.headersSent) {
          answered = true;
          clearTimeout(idle);
          response.end();
          watchFlush();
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
        headers: relayedHeaders(request),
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
      if (!current.send({ kind: 'data', streamId, chunk })) {
        stop(503, 'The tunnel is overloaded');
        return;
      }
      if (current.congested()) {
        request.pause();
        stopWaiting = whenDrained(
          () => !current.congested(),
          () => {
            if (!settled) request.resume();
          },
        );
      }
    });
    request.on('end', () => {
      if (settled) return;
      current.send({ kind: 'end', streamId });
      if (current.streams.finish(streamId, 'sent')) settled = true;
    });
    response.on('close', () => {
      if (!response.writableFinished) {
        stop(499, 'The browser went away');
        return;
      }
      if (settled) return;
      settled = true;
      if (current.streams.finish(streamId, 'received')) return;
      current.streams.drop(streamId);
      current.send({ kind: 'reset', streamId, reason: 'Answered before the body ended' });
      request.resume();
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
    let refusal: { status: number; headers: HeaderList; chunks: Buffer[]; size: number } | null =
      null;
    let stopWaiting = noWait;
    const waiting = setTimeout(() => {
      fail(504, 'No answer to the WebSocket');
    }, limits.idleMs);
    const settle = () => {
      settled = true;
      clearTimeout(waiting);
      stopWaiting();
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
          if (settled) return;
          const payload = bufferOf(data);
          if (!current.send({ kind: 'ws-message', streamId, isBinary, payload })) {
            fail(503, 'The tunnel is overloaded');
            return;
          }
          if (current.congested()) {
            client.pause();
            stopWaiting = whenDrained(
              () => !current.congested(),
              () => {
                if (!settled) client.resume();
              },
            );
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
            if (browser.bufferedAmount > limits.streamBufferBytes) {
              fail(502, 'The browser is not reading');
            }
            return;
          }
          if (frame.kind === 'close') {
            settle();
            closeSocket(browser, frame.code, frame.reason);
            return;
          }
        } else if (frame.kind === 'response-head' && refusal === null) {
          if (frame.head.status === 101) accept(protocolOf(frame.head.headers));
          else
            refusal = {
              status: frame.head.status,
              headers: frame.head.headers,
              chunks: [],
              size: 0,
            };
          return;
        } else if (frame.kind === 'data' && refusal !== null) {
          refusal.chunks.push(frame.chunk);
          refusal.size += frame.chunk.length;
          if (refusal.size > smallBodyLimit) fail(502, 'Refusal body is too large');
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
        headers: relayedHeaders(request),
        isWebSocket: true,
      },
    });
  };

  const server = createServer((request, response) => {
    const target = request.url ?? '';
    if (refusesOrigin(request)) {
      request.resume();
      sendText(response, 403, 'Forbidden origin');
      return;
    }
    if (!isOriginFormTarget(target)) {
      request.resume();
      sendText(response, 400, 'Bad request target');
      return;
    }
    const path = pathOf(target);
    if (path === enrollPath) {
      enrollBoard(request, response).catch(() => {
        if (response.headersSent) response.destroy();
        else sendJson(response, 400, { error: 'Bad enrollment request' });
      });
      return;
    }
    if (path === challengePath) {
      request.resume();
      issueChallenge(response);
      return;
    }
    if (path === verifyPath) {
      request.resume();
      verifyBoard(request, response);
      return;
    }
    if (path === healthPath) {
      request.resume();
      sendJson(response, 200, { ok: true, version: options.version ?? null });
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
    const target = request.url ?? '';
    if (refusesOrigin(request)) {
      rejectUpgrade(socket, 403);
      return;
    }
    if (!isOriginFormTarget(target)) {
      rejectUpgrade(socket, 400);
      return;
    }
    const path = pathOf(target);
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

function pathOf(target: string): string {
  return target.split('?')[0] ?? '/';
}

function signatureMatches(
  host: string,
  nonce: string,
  signature: string,
  publicKeyPem: string,
): boolean {
  try {
    return verify(
      null,
      challengeMessage(host, nonce),
      createPublicKey(publicKeyPem),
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
      if (size > smallBodyLimit) {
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

function refuse(socket: Duplex, status: number, message: string): void {
  writeRefusal(
    socket,
    status,
    [['content-type', 'text/plain; charset=utf-8']],
    Buffer.from(message),
  );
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
