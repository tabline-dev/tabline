import { createPrivateKey, type KeyObject, sign, timingSafeEqual } from 'node:crypto';
import { type ClientRequest, request as httpRequest, type IncomingMessage } from 'node:http';
import type { TunnelState } from '@tracker/core/types';
import {
  agentPath,
  bufferOf,
  challengeMessage,
  challengePath,
  createStreamTable,
  decodeFrame,
  encodeFrame,
  type Frame,
  forwardableHeaders,
  type HeaderList,
  isSendableCloseCode,
  maxFramePayload,
  maxTunnelMessage,
  nonceHeader,
  type StreamOpen,
  signatureHeader,
  TunnelProtocolError,
  whenDrained,
} from '@tracker/relay/protocol';
import { type RawData, WebSocket } from 'ws';
import { loopback } from './loopback.ts';
import {
  deviceNotPaired,
  deviceNotPairedReason,
  type RemoteAdmission,
  remoteRefusal,
} from './remote-admission.ts';
import { tunnelMarkHeader } from './tunnel-mark.ts';

export interface Backoff {
  readonly firstMs: number;
  readonly maxMs: number;
}

export const defaultBackoff: Backoff = { firstMs: 1000, maxMs: 30_000 };

export interface ConnectorBuffers {
  readonly streamHighWaterBytes: number;
  readonly streamBytes: number;
  readonly tunnelHighWaterBytes: number;
  readonly tunnelBytes: number;
}

export const defaultConnectorBuffers: ConnectorBuffers = {
  streamHighWaterBytes: 1024 * 1024,
  streamBytes: 4 * 1024 * 1024,
  tunnelHighWaterBytes: 1024 * 1024,
  tunnelBytes: 16 * 1024 * 1024,
};

export const defaultStreamHoldMs = 5000;

export interface ConnectorOptions {
  readonly relayUrl: string;
  readonly privateKey: string;
  readonly boardPort: number;
  readonly boardToken: string;
  readonly tunnelMark: string;
  readonly admitsRemote: RemoteAdmission;
  readonly backoff?: Backoff;
  readonly buffers?: Partial<ConnectorBuffers>;
  readonly silenceMs?: number;
  readonly streamHoldMs?: number;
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

interface TunnelLink {
  readonly send: (frame: Frame) => boolean;
  readonly congested: () => boolean;
  readonly holdIncoming: () => () => void;
}

interface StreamContext {
  readonly streamId: number;
  readonly open: StreamOpen;
  readonly port: number;
  readonly mark: string;
  readonly link: TunnelLink;
  readonly buffers: ConnectorBuffers;
  readonly holdMs: number;
  readonly finish: (direction: 'sent' | 'received') => boolean;
  readonly drop: () => void;
}

const streamLimit = 64;
const defaultSilenceMs = 60_000;
const challengeTimeoutMs = 10_000;
const refusalTextLimit = 1024;
const noWait = (): void => undefined;

export function agentUrlOf(relayUrl: string): string {
  const url = new URL(agentPath, relayUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

export function startConnector(options: ConnectorOptions): Connector {
  const backoff = options.backoff ?? defaultBackoff;
  const buffers: ConnectorBuffers = { ...defaultConnectorBuffers, ...options.buffers };
  const privateKey = createPrivateKey(options.privateKey);
  const agentUrl = agentUrlOf(options.relayUrl);
  const relayHost = new URL(options.relayUrl).hostname;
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

  const retryLater = (error: string) => {
    if (stopped) return;
    setState('reconnecting', error);
    retry = setTimeout(connect, delayMs);
    retry.unref();
    delayMs = Math.min(delayMs * 2, backoff.maxMs);
  };

  const connect = () => {
    retry = null;
    proveToRelay(options.relayUrl, relayHost, privateKey).then(
      (proof) => {
        if (!stopped) openTunnel(proof);
      },
      (error: unknown) => {
        retryLater(
          error instanceof RelayHostMismatch
            ? error.message
            : `Could not reach the relay: ${causeOf(error)}`,
        );
      },
    );
  };

  const openTunnel = (proof: { nonce: string; signature: string }) => {
    const current = new WebSocket(agentUrl, {
      perMessageDeflate: false,
      maxPayload: maxTunnelMessage,
      headers: { [nonceHeader]: proof.nonce, [signatureHeader]: proof.signature },
    });
    socket = current;
    const streams = createStreamTable<AgentStream>(streamLimit);
    let refusal: string | null = null;
    let closeReason: string | null = null;
    let holds = 0;
    const silence = setTimeout(() => {
      closeReason = 'The relay went silent';
      current.terminate();
    }, options.silenceMs ?? defaultSilenceMs);
    const link: TunnelLink = {
      send: (frame) => {
        if (current.readyState !== WebSocket.OPEN) return false;
        const carriesPayload = frame.kind === 'data' || frame.kind === 'ws-message';
        if (carriesPayload && current.bufferedAmount > buffers.tunnelBytes) return false;
        current.send(encodeFrame(frame));
        return true;
      },
      congested: () => current.bufferedAmount > buffers.tunnelHighWaterBytes,
      holdIncoming: () => {
        holds += 1;
        if (holds === 1) current.pause();
        let released = false;
        return () => {
          if (released) return;
          released = true;
          holds -= 1;
          if (holds === 0 && current.readyState === WebSocket.OPEN) current.resume();
        };
      },
    };
    const answer = (streamId: number, status: number, error: string, reason?: string) => {
      link.send({
        kind: 'response-head',
        streamId,
        head: {
          status,
          headers: [
            ['content-type', 'application/json; charset=utf-8'],
            ['cache-control', 'no-store'],
          ],
        },
      });
      const body = reason === undefined ? { error } : { error, reason };
      link.send({ kind: 'data', streamId, chunk: Buffer.from(JSON.stringify(body)) });
      link.send({ kind: 'end', streamId });
    };
    const openStream = (streamId: number, open: StreamOpen) => {
      if (streams.get(streamId) !== undefined || streams.size >= streamLimit) {
        link.send({ kind: 'reset', streamId, reason: 'Stream id in use or too many streams' });
        return;
      }
      if (carriesToken(open, options.boardToken)) {
        answer(streamId, 403, remoteRefusal);
        return;
      }
      if (!options.admitsRemote(open)) {
        if (carriesCredentials(open)) {
          answer(streamId, 401, deviceNotPaired, deviceNotPairedReason);
        } else {
          answer(streamId, 403, remoteRefusal);
        }
        return;
      }
      const context: StreamContext = {
        streamId,
        open,
        port: options.boardPort,
        mark: options.tunnelMark,
        link,
        buffers,
        holdMs: options.streamHoldMs ?? defaultStreamHoldMs,
        finish: (direction) => streams.finish(streamId, direction),
        drop: () => {
          streams.drop(streamId);
        },
      };
      streams.accept(streamId, open.isWebSocket ? forwardSocket(context) : forwardRequest(context));
    };
    current.on('open', () => {
      delayMs = backoff.firstMs;
      setState('connected', null);
    });
    current.on('unexpected-response', (_request, response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        if (text.length < refusalTextLimit) text += chunk;
      });
      response.on('end', () => {
        refusal = `The relay refused the tunnel (${String(response.statusCode ?? 0)}): ${text.slice(0, refusalTextLimit)}`;
        current.terminate();
      });
    });
    current.on('ping', () => {
      silence.refresh();
    });
    current.on('error', (error) => {
      closeReason ??= `Could not reach the relay: ${error.message}`;
    });
    current.on('message', (data: RawData, isBinary) => {
      silence.refresh();
      if (!isBinary) return;
      let frame: Frame;
      try {
        frame = decodeFrame(bufferOf(data));
      } catch (error) {
        const streamId = error instanceof TunnelProtocolError ? error.streamId : null;
        if (streamId === null) {
          current.close(1002, 'Malformed frame');
          return;
        }
        const existing = streams.drop(streamId);
        if (existing === undefined) {
          answer(streamId, 400, 'Bad request');
          return;
        }
        existing.abandon();
        link.send({ kind: 'reset', streamId, reason: 'Malformed frame' });
        return;
      }
      if (frame.kind !== 'open') {
        try {
          streams.get(frame.streamId)?.receive(frame);
        } catch {
          streams.drop(frame.streamId)?.abandon();
          link.send({ kind: 'reset', streamId: frame.streamId, reason: 'The stream failed' });
        }
        return;
      }
      try {
        openStream(frame.streamId, frame.open);
      } catch {
        streams.drop(frame.streamId)?.abandon();
        answer(frame.streamId, 400, 'Bad request');
      }
    });
    current.on('close', (code, reason) => {
      clearTimeout(silence);
      for (const stream of streams.dropAll()) stream.abandon();
      if (socket === current) socket = null;
      const relayReason = reason.toString();
      retryLater(
        refusal ??
          (relayReason !== ''
            ? `The relay closed the tunnel: ${relayReason}`
            : (closeReason ?? `The tunnel closed (${String(code)})`)),
      );
    });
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

export async function proveToRelay(
  relayUrl: string,
  relayHost: string,
  privateKey: KeyObject,
  signal?: AbortSignal,
): Promise<{ nonce: string; signature: string }> {
  const timeout = AbortSignal.timeout(challengeTimeoutMs);
  const response = await fetch(new URL(challengePath, relayUrl), {
    signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
  });
  const body: unknown = await response.json().catch(() => null);
  const nonce =
    typeof body === 'object' && body !== null && 'nonce' in body ? body.nonce : undefined;
  if (!response.ok || typeof nonce !== 'string') {
    throw new Error(`the relay answered ${String(response.status)} to the challenge`);
  }
  const servedHost =
    typeof body === 'object' && body !== null && 'host' in body ? body.host : undefined;
  if (typeof servedHost === 'string' && servedHost !== relayHost) {
    throw new RelayHostMismatch(servedHost, relayHost);
  }
  return {
    nonce,
    signature: sign(null, challengeMessage(relayHost, nonce), privateKey).toString('base64'),
  };
}

class RelayHostMismatch extends Error {
  constructor(servedHost: string, relayHost: string) {
    super(
      `The relay serves ${servedHost}, but this board reaches it as ${relayHost}; run tabline remote connect https://${servedHost}`,
    );
    this.name = new.target.name;
  }
}

function causeOf(error: unknown): string {
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause instanceof Error) return cause.message;
  return error instanceof Error ? error.message : String(error);
}

function carriesToken(open: StreamOpen, token: string): boolean {
  const presented = open.headers
    .filter(([name]) => name.toLowerCase() === 'authorization')
    .map(([, value]) => value.replace(/^Bearer\s+/i, '').trim());
  const queryToken = new URL(open.path, 'http://localhost').searchParams.getAll('token');
  return [...presented, ...queryToken].some((value) => sameText(value, token));
}

function carriesCredentials(open: StreamOpen): boolean {
  const hasHeader = open.headers.some(([name]) => name.toLowerCase() === 'authorization');
  return hasHeader || new URL(open.path, 'http://localhost').searchParams.has('token');
}

function sameText(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const replacedOnTheWay: ReadonlySet<string> = new Set([
  'host',
  'origin',
  'content-length',
  'transfer-encoding',
  tunnelMarkHeader,
]);

function boardHeaders(headers: HeaderList, port: number, mark: string): HeaderList {
  return [
    ['host', `${loopback}:${String(port)}`],
    ...headers.filter(([name]) => !replacedOnTheWay.has(name.toLowerCase())),
    [tunnelMarkHeader, mark],
  ];
}

function forwardRequest(context: StreamContext): AgentStream {
  const { streamId, open, link, buffers } = context;
  let answered = false;
  let settled = false;
  let outgoing: ClientRequest | null = null;
  let stopWaiting = noWait;
  let releaseTunnel = noWait;
  const settle = () => {
    settled = true;
    stopWaiting();
    releaseTunnel();
    context.drop();
  };
  const holdTunnelUntilDrained = (request: ClientRequest) => {
    if (releaseTunnel !== noWait || request.writableLength <= buffers.streamHighWaterBytes) return;
    const release = link.holdIncoming();
    const giveUp = setTimeout(() => {
      reset('The board is not reading');
    }, context.holdMs);
    releaseTunnel = () => {
      clearTimeout(giveUp);
      releaseTunnel = noWait;
      release();
    };
    request.once('drain', () => {
      releaseTunnel();
    });
  };
  const reset = (reason: string) => {
    if (settled) return;
    settle();
    link.send({ kind: 'reset', streamId, reason });
    outgoing?.destroy();
  };
  const fail = () => {
    if (settled) return;
    if (answered) {
      reset('The board listener failed');
      return;
    }
    settle();
    link.send({ kind: 'response-head', streamId, head: { status: 502, headers: [] } });
    link.send({ kind: 'end', streamId });
  };
  const relayAnswer = (response: IncomingMessage) => {
    answered = true;
    link.send({
      kind: 'response-head',
      streamId,
      head: {
        status: response.statusCode ?? 502,
        headers: forwardableHeaders(response.rawHeaders),
      },
    });
    response.on('data', (chunk: Buffer) => {
      if (settled) return;
      if (!link.send({ kind: 'data', streamId, chunk })) {
        reset('The tunnel is overloaded');
        return;
      }
      if (link.congested()) {
        response.pause();
        stopWaiting = whenDrained(
          () => !link.congested(),
          () => {
            if (!settled) response.resume();
          },
        );
      }
    });
    response.on('end', () => {
      if (settled) return;
      link.send({ kind: 'end', streamId });
      if (context.finish('sent')) settled = true;
    });
    response.on('error', fail);
  };
  const startRequest = (hasBody: boolean): ClientRequest => {
    const framing: HeaderList = hasBody ? [['transfer-encoding', 'chunked']] : [];
    const started = httpRequest({
      host: loopback,
      port: context.port,
      method: open.method,
      path: open.path,
      headers: [...boardHeaders(open.headers, context.port, context.mark), ...framing].flat(),
      agent: false,
    });
    started.on('response', relayAnswer);
    started.on('error', fail);
    outgoing = started;
    return started;
  };
  return {
    receive: (frame) => {
      if (settled) return;
      if (frame.kind === 'data') {
        const request = outgoing ?? startRequest(true);
        request.write(frame.chunk);
        if (request.writableLength > buffers.streamBytes) reset('The board is not reading');
        else holdTunnelUntilDrained(request);
        return;
      }
      if (frame.kind === 'end') {
        (outgoing ?? startRequest(false)).end();
        if (context.finish('received')) settled = true;
        return;
      }
      settle();
      outgoing?.destroy();
    },
    abandon: () => {
      settled = true;
      stopWaiting();
      releaseTunnel();
      outgoing?.destroy();
    },
  };
}

function headerObjectOf(headers: HeaderList): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [name, value] of headers) {
    const key = name.toLowerCase();
    const known = merged[key];
    merged[key] = known === undefined ? value : `${known}${key === 'cookie' ? '; ' : ', '}${value}`;
  }
  return merged;
}

function forwardSocket(context: StreamContext): AgentStream {
  const { streamId, open, link, buffers } = context;
  const protocols = open.headers
    .filter(([name]) => name.toLowerCase() === 'sec-websocket-protocol')
    .flatMap(([, value]) => value.split(','))
    .map((protocol) => protocol.trim())
    .filter((protocol) => protocol !== '');
  const headers = headerObjectOf(
    boardHeaders(open.headers, context.port, context.mark).filter(
      ([name]) => !['host', 'sec-websocket-protocol'].includes(name.toLowerCase()),
    ),
  );
  const board = new WebSocket(`ws://${loopback}:${String(context.port)}${open.path}`, protocols, {
    headers,
    perMessageDeflate: false,
    maxPayload: maxFramePayload,
  });
  let opened = false;
  let settled = false;
  let stopWaiting = noWait;
  const settle = () => {
    settled = true;
    stopWaiting();
    context.drop();
  };
  const reset = (reason: string) => {
    if (settled) return;
    settle();
    link.send({ kind: 'reset', streamId, reason });
    board.terminate();
  };
  board.on('open', () => {
    opened = true;
    link.send({
      kind: 'response-head',
      streamId,
      head: {
        status: 101,
        headers: board.protocol === '' ? [] : [['sec-websocket-protocol', board.protocol]],
      },
    });
  });
  board.on('unexpected-response', (request, response) => {
    link.send({
      kind: 'response-head',
      streamId,
      head: {
        status: response.statusCode ?? 502,
        headers: forwardableHeaders(response.rawHeaders),
      },
    });
    response.on('data', (chunk: Buffer) => {
      link.send({ kind: 'data', streamId, chunk });
    });
    response.on('end', () => {
      link.send({ kind: 'end', streamId });
      settle();
      request.destroy();
    });
  });
  board.on('error', () => {
    if (settled) return;
    if (opened) {
      reset('The board socket failed');
      return;
    }
    settle();
    link.send({ kind: 'response-head', streamId, head: { status: 502, headers: [] } });
    link.send({ kind: 'end', streamId });
  });
  board.on('message', (data: RawData, isBinary) => {
    if (settled) return;
    if (!link.send({ kind: 'ws-message', streamId, isBinary, payload: bufferOf(data) })) {
      reset('The tunnel is overloaded');
      return;
    }
    if (link.congested()) {
      board.pause();
      stopWaiting = whenDrained(
        () => !link.congested(),
        () => {
          if (!settled) board.resume();
        },
      );
    }
  });
  board.on('close', (code, reason) => {
    if (settled || !opened) return;
    settle();
    link.send({ kind: 'close', streamId, code, reason: reason.toString() });
  });
  return {
    receive: (frame) => {
      if (settled) return;
      if (frame.kind === 'ws-message' && opened) {
        board.send(frame.payload, { binary: frame.isBinary });
        if (board.bufferedAmount > buffers.streamBytes) reset('The board is not reading');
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
      stopWaiting();
      board.terminate();
    },
  };
}
