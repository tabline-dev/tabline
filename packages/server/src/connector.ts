import { createPrivateKey, type KeyObject, sign, timingSafeEqual } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import type { TunnelState } from '@tracker/core/types';
import {
  type AgentHandshake,
  agentPath,
  bufferOf,
  challengeContext,
  createStreamTable,
  decodeFrame,
  encodeFrame,
  type Frame,
  forwardableHeaders,
  type HeaderList,
  isSendableCloseCode,
  type StreamOpen,
} from '@tracker/relay/protocol';
import { type RawData, WebSocket } from 'ws';
import { loopback } from './loopback.ts';
import { type RemoteAdmission, remoteRefusal } from './remote-admission.ts';

export interface Backoff {
  readonly firstMs: number;
  readonly maxMs: number;
}

export const defaultBackoff: Backoff = { firstMs: 1000, maxMs: 30_000 };

export interface ConnectorOptions {
  readonly relayUrl: string;
  readonly privateKey: string;
  readonly boardPort: number;
  readonly boardToken: string;
  readonly admitsRemote: RemoteAdmission;
  readonly backoff?: Backoff;
  readonly silenceMs?: number;
  readonly onStateChange?: () => void;
}

export interface ConnectorState {
  readonly tunnel: TunnelState;
  readonly lastError: string | null;
}

export interface Connector {
  readonly state: () => ConnectorState;
  readonly stop: () => Promise<void>;
}

interface AgentStream {
  readonly receive: (frame: Frame) => void;
  readonly abandon: () => void;
}

const streamLimit = 64;
const defaultSilenceMs = 60_000;

export function agentUrlOf(relayUrl: string): string {
  const url = new URL(agentPath, relayUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

export function startConnector(options: ConnectorOptions): Connector {
  const backoff = options.backoff ?? defaultBackoff;
  const privateKey = createPrivateKey(options.privateKey);
  let tunnel: TunnelState = 'connecting';
  let lastError: string | null = null;
  let delayMs = backoff.firstMs;
  let socket: WebSocket | null = null;
  let retry: NodeJS.Timeout | null = null;
  let stopped = false;
  const setState = (next: TunnelState, error: string | null = lastError) => {
    const changed = next !== tunnel || error !== lastError;
    tunnel = next;
    lastError = error;
    if (changed) options.onStateChange?.();
  };

  const connect = () => {
    retry = null;
    const current = new WebSocket(agentUrlOf(options.relayUrl), { perMessageDeflate: false });
    socket = current;
    const streams = createStreamTable<AgentStream>(streamLimit);
    let ready = false;
    let closeReason: string | null = null;
    const silence = setTimeout(() => {
      closeReason = 'The relay went silent';
      current.terminate();
    }, options.silenceMs ?? defaultSilenceMs);
    const send = (frame: Frame) => {
      if (current.readyState === WebSocket.OPEN) current.send(encodeFrame(frame));
    };
    current.on('ping', () => {
      silence.refresh();
    });
    current.on('error', (error) => {
      closeReason = `Could not reach the relay: ${error.message}`;
    });
    current.on('message', (data: RawData, isBinary) => {
      silence.refresh();
      if (!ready) {
        ready = answerHandshake(current, bufferOf(data), privateKey);
        if (ready) {
          delayMs = backoff.firstMs;
          setState('connected', null);
        }
        return;
      }
      if (!isBinary) return;
      let frame: Frame;
      try {
        frame = decodeFrame(bufferOf(data));
      } catch {
        current.close(1002, 'Malformed frame');
        return;
      }
      if (frame.kind === 'open') {
        openStream(frame.streamId, frame.open);
        return;
      }
      streams.get(frame.streamId)?.receive(frame);
    });
    current.on('close', (code, reason) => {
      clearTimeout(silence);
      for (const stream of streams.dropAll()) stream.abandon();
      if (socket === current) socket = null;
      if (stopped) return;
      const relayReason = reason.toString();
      const error =
        relayReason !== '' ? `The relay closed the tunnel: ${relayReason}` : closeReason;
      setState('reconnecting', error ?? `The tunnel closed (${String(code)})`);
      retry = setTimeout(connect, delayMs);
      retry.unref();
      delayMs = Math.min(delayMs * 2, backoff.maxMs);
    });

    const openStream = (streamId: number, open: StreamOpen) => {
      const refuse = () => {
        send({ kind: 'response-head', streamId, head: refusalHead });
        send({
          kind: 'data',
          streamId,
          chunk: Buffer.from(JSON.stringify({ error: remoteRefusal })),
        });
        send({ kind: 'end', streamId });
      };
      if (carriesToken(open, options.boardToken) || !options.admitsRemote(open)) {
        refuse();
        return;
      }
      const stream = open.isWebSocket
        ? forwardSocket(streamId, open, options.boardPort, send, () => streams.drop(streamId))
        : forwardRequest(
            streamId,
            open,
            options.boardPort,
            send,
            (direction) => streams.finish(streamId, direction),
            () => streams.drop(streamId),
          );
      if (!streams.accept(streamId, stream)) {
        stream.abandon();
        send({ kind: 'reset', streamId, reason: 'Stream id already in use or too many streams' });
      }
    };
  };

  connect();
  return {
    state: () => ({ tunnel, lastError }),
    stop: async () => {
      if (stopped) return;
      stopped = true;
      if (retry !== null) clearTimeout(retry);
      setState('off', null);
      const closing = socket;
      if (closing === null) return;
      await new Promise<void>((resolve) => {
        closing.once('close', () => {
          resolve();
        });
        closing.close(1000, 'The board stopped remote access');
        setTimeout(() => {
          closing.terminate();
        }, 1000).unref();
      });
    },
  };
}

const refusalHead = {
  status: 403,
  headers: [
    ['content-type', 'application/json; charset=utf-8'],
    ['cache-control', 'no-store'],
  ],
} as const;

function answerHandshake(socket: WebSocket, data: Buffer, privateKey: KeyObject): boolean {
  let message: AgentHandshake;
  try {
    message = JSON.parse(data.toString('utf8')) as AgentHandshake;
  } catch {
    socket.close(1002, 'Malformed handshake');
    return false;
  }
  if (message.type === 'challenge') {
    const signature = sign(null, Buffer.from(`${challengeContext}${message.nonce}`), privateKey);
    socket.send(JSON.stringify({ type: 'proof', signature: signature.toString('base64') }));
    return false;
  }
  return message.type === 'ready';
}

function carriesToken(open: StreamOpen, token: string): boolean {
  const presented = open.headers
    .filter(([name]) => name.toLowerCase() === 'authorization')
    .map(([, value]) => value.replace(/^Bearer\s+/i, '').trim());
  const queryToken = new URL(open.path, 'http://localhost').searchParams.getAll('token');
  return [...presented, ...queryToken].some((value) => sameText(value, token));
}

function sameText(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function boardHeaders(headers: HeaderList, port: number): HeaderList {
  return [
    ['host', `${loopback}:${String(port)}`],
    ...headers.filter(([name]) => !['host', 'origin'].includes(name.toLowerCase())),
  ];
}

function forwardRequest(
  streamId: number,
  open: StreamOpen,
  port: number,
  send: (frame: Frame) => void,
  finish: (direction: 'sent' | 'received') => boolean,
  drop: () => void,
): AgentStream {
  let answered = false;
  let settled = false;
  const outgoing = httpRequest({
    host: loopback,
    port,
    method: open.method,
    path: open.path,
    headers: boardHeaders(open.headers, port).flat(),
  });
  const fail = () => {
    if (settled) return;
    settled = true;
    drop();
    if (answered) {
      send({ kind: 'reset', streamId, reason: 'The board listener failed' });
      return;
    }
    send({ kind: 'response-head', streamId, head: { status: 502, headers: [] } });
    send({ kind: 'end', streamId });
  };
  outgoing.on('response', (response) => {
    answered = true;
    send({
      kind: 'response-head',
      streamId,
      head: {
        status: response.statusCode ?? 502,
        headers: forwardableHeaders(response.rawHeaders),
      },
    });
    response.on('data', (chunk: Buffer) => {
      if (!settled) send({ kind: 'data', streamId, chunk });
    });
    response.on('end', () => {
      if (settled) return;
      send({ kind: 'end', streamId });
      if (finish('sent')) settled = true;
    });
    response.on('error', fail);
  });
  outgoing.on('error', fail);
  return {
    receive: (frame) => {
      if (frame.kind === 'data') {
        outgoing.write(frame.chunk);
        return;
      }
      if (frame.kind === 'end') {
        outgoing.end();
        if (finish('received')) settled = true;
        return;
      }
      settled = true;
      drop();
      outgoing.destroy();
    },
    abandon: () => {
      settled = true;
      outgoing.destroy();
    },
  };
}

function forwardSocket(
  streamId: number,
  open: StreamOpen,
  port: number,
  send: (frame: Frame) => void,
  drop: () => void,
): AgentStream {
  const protocols = open.headers
    .filter(([name]) => name.toLowerCase() === 'sec-websocket-protocol')
    .flatMap(([, value]) => value.split(','))
    .map((protocol) => protocol.trim())
    .filter((protocol) => protocol !== '');
  const headers = Object.fromEntries(
    boardHeaders(open.headers, port).filter(
      ([name]) => !['host', 'sec-websocket-protocol'].includes(name.toLowerCase()),
    ),
  );
  const board = new WebSocket(`ws://${loopback}:${String(port)}${open.path}`, protocols, {
    headers,
    perMessageDeflate: false,
  });
  let opened = false;
  let settled = false;
  const settle = () => {
    settled = true;
    drop();
  };
  board.on('open', () => {
    opened = true;
    send({
      kind: 'response-head',
      streamId,
      head: {
        status: 101,
        headers: board.protocol === '' ? [] : [['sec-websocket-protocol', board.protocol]],
      },
    });
  });
  board.on('unexpected-response', (request, response) => {
    send({
      kind: 'response-head',
      streamId,
      head: {
        status: response.statusCode ?? 502,
        headers: forwardableHeaders(response.rawHeaders),
      },
    });
    response.on('data', (chunk: Buffer) => {
      send({ kind: 'data', streamId, chunk });
    });
    response.on('end', () => {
      send({ kind: 'end', streamId });
      settle();
      request.destroy();
    });
  });
  board.on('error', () => {
    if (settled) return;
    settle();
    if (opened) {
      send({ kind: 'reset', streamId, reason: 'The board socket failed' });
      return;
    }
    send({ kind: 'response-head', streamId, head: { status: 502, headers: [] } });
    send({ kind: 'end', streamId });
  });
  board.on('message', (data: RawData, isBinary) => {
    if (!settled) send({ kind: 'ws-message', streamId, isBinary, payload: bufferOf(data) });
  });
  board.on('close', (code, reason) => {
    if (settled || !opened) return;
    settle();
    send({ kind: 'close', streamId, code, reason: reason.toString() });
  });
  return {
    receive: (frame) => {
      if (frame.kind === 'ws-message' && opened) {
        board.send(frame.payload, { binary: frame.isBinary });
        return;
      }
      settle();
      if (frame.kind === 'close' && opened) {
        if (isSendableCloseCode(frame.code) && Buffer.byteLength(frame.reason) <= 123) {
          board.close(frame.code, frame.reason);
        } else {
          board.close();
        }
        return;
      }
      board.terminate();
    },
    abandon: () => {
      settled = true;
      board.terminate();
    },
  };
}
