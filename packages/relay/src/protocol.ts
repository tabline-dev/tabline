export type HeaderList = readonly (readonly [string, string])[];

export interface StreamOpen {
  readonly method: string;
  readonly path: string;
  readonly headers: HeaderList;
  readonly isWebSocket: boolean;
}

export interface ResponseHead {
  readonly status: number;
  readonly headers: HeaderList;
}

export type Frame =
  | { readonly kind: 'open'; readonly streamId: number; readonly open: StreamOpen }
  | { readonly kind: 'data'; readonly streamId: number; readonly chunk: Buffer }
  | { readonly kind: 'end'; readonly streamId: number }
  | { readonly kind: 'response-head'; readonly streamId: number; readonly head: ResponseHead }
  | {
      readonly kind: 'ws-message';
      readonly streamId: number;
      readonly isBinary: boolean;
      readonly payload: Buffer;
    }
  | {
      readonly kind: 'close';
      readonly streamId: number;
      readonly code: number;
      readonly reason: string;
    }
  | { readonly kind: 'reset'; readonly streamId: number; readonly reason: string };

export type FrameKind = Frame['kind'];

export const maxStreamId = 0xffff_ffff;

export const agentPath = '/_relay/agent';
export const challengePath = '/_relay/challenge';
export const enrollPath = '/_relay/enroll';
export const healthPath = '/_relay/health';
export const verifyPath = '/_relay/verify';

export const nonceHeader = 'x-relay-nonce';
export const signatureHeader = 'x-relay-signature';

export const maxFramePayload = 1024 * 1024;
export const maxTunnelMessage = maxFramePayload + 64 * 1024;

const challengeContext = 'tracker-relay-agent-v2';

export function challengeMessage(host: string, nonce: string): Buffer {
  return Buffer.from(`${challengeContext}\n${host}\n${nonce}`);
}

export class TunnelProtocolError extends Error {
  readonly streamId: number | null;

  constructor(message: string, streamId: number | null = null) {
    super(message);
    this.name = new.target.name;
    this.streamId = streamId;
  }
}

export function isOriginFormTarget(target: string): boolean {
  if (!target.startsWith('/') || target.startsWith('//')) return false;
  for (const character of target) {
    const code = character.charCodeAt(0);
    if (code <= 0x20 || code === 0x7f) return false;
  }
  try {
    new URL(target, 'http://relay.invalid');
    return true;
  } catch {
    return false;
  }
}

const kindCodes: Readonly<Record<FrameKind, number>> = {
  open: 1,
  data: 2,
  end: 3,
  'response-head': 4,
  'ws-message': 5,
  close: 6,
  reset: 7,
};

const kindsByCode: ReadonlyMap<number, FrameKind> = new Map(
  Object.entries(kindCodes).map(([kind, code]) => [code, kind as FrameKind]),
);

const headerSize = 5;

export function encodeFrame(frame: Frame): Buffer {
  const payload = payloadOf(frame);
  const header = Buffer.alloc(headerSize);
  header.writeUInt32BE(frame.streamId, 0);
  header.writeUInt8(kindCodes[frame.kind], 4);
  return Buffer.concat([header, payload]);
}

function payloadOf(frame: Frame): Buffer {
  switch (frame.kind) {
    case 'open':
      return Buffer.from(JSON.stringify(frame.open));
    case 'data':
      return frame.chunk;
    case 'end':
      return Buffer.alloc(0);
    case 'response-head':
      return Buffer.from(JSON.stringify(frame.head));
    case 'ws-message':
      return Buffer.concat([Buffer.from([frame.isBinary ? 1 : 0]), frame.payload]);
    case 'close': {
      const code = Buffer.alloc(2);
      code.writeUInt16BE(frame.code, 0);
      return Buffer.concat([code, Buffer.from(frame.reason)]);
    }
    case 'reset':
      return Buffer.from(frame.reason);
  }
}

export function decodeFrame(bytes: Buffer): Frame {
  if (bytes.length < headerSize) throw new TunnelProtocolError('Frame is shorter than its header');
  const streamId = bytes.readUInt32BE(0);
  const kind = kindsByCode.get(bytes.readUInt8(4));
  if (kind === undefined) throw new TunnelProtocolError('Frame kind is unknown', streamId);
  try {
    return decodePayload(kind, streamId, bytes.subarray(headerSize));
  } catch (error) {
    if (error instanceof TunnelProtocolError)
      throw new TunnelProtocolError(error.message, streamId);
    throw error;
  }
}

function decodePayload(kind: FrameKind, streamId: number, payload: Buffer): Frame {
  switch (kind) {
    case 'open':
      return { kind, streamId, open: streamOpenOf(parseJson(payload)) };
    case 'data':
      return { kind, streamId, chunk: Buffer.from(payload) };
    case 'end':
      return { kind, streamId };
    case 'response-head':
      return { kind, streamId, head: responseHeadOf(parseJson(payload)) };
    case 'ws-message': {
      if (payload.length < 1) throw new TunnelProtocolError('WebSocket message lacks its flag');
      return {
        kind,
        streamId,
        isBinary: payload.readUInt8(0) === 1,
        payload: Buffer.from(payload.subarray(1)),
      };
    }
    case 'close': {
      if (payload.length < 2) throw new TunnelProtocolError('Close frame lacks its code');
      return {
        kind,
        streamId,
        code: payload.readUInt16BE(0),
        reason: payload.subarray(2).toString('utf8'),
      };
    }
    case 'reset':
      return { kind, streamId, reason: payload.toString('utf8') };
  }
}

function parseJson(payload: Buffer): unknown {
  try {
    return JSON.parse(payload.toString('utf8'));
  } catch {
    throw new TunnelProtocolError('Frame payload is not JSON');
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function headerListOf(value: unknown): HeaderList {
  if (!Array.isArray(value)) throw new TunnelProtocolError('Headers are not a list');
  return value.map((pair: unknown) => {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== 'string' ||
      typeof pair[1] !== 'string'
    ) {
      throw new TunnelProtocolError('A header is not a name and a value');
    }
    return [pair[0], pair[1]] as const;
  });
}

function streamOpenOf(value: unknown): StreamOpen {
  if (
    !isRecord(value) ||
    typeof value['method'] !== 'string' ||
    typeof value['path'] !== 'string' ||
    !isOriginFormTarget(value['path']) ||
    typeof value['isWebSocket'] !== 'boolean'
  ) {
    throw new TunnelProtocolError('Open frame does not describe a request');
  }
  return {
    method: value['method'],
    path: value['path'],
    headers: headerListOf(value['headers']),
    isWebSocket: value['isWebSocket'],
  };
}

function responseHeadOf(value: unknown): ResponseHead {
  const status = isRecord(value) ? value['status'] : undefined;
  if (!isRecord(value) || typeof status !== 'number' || !isHttpStatus(status)) {
    throw new TunnelProtocolError('Response head does not carry a status');
  }
  return { status, headers: headerListOf(value['headers']) };
}

function isHttpStatus(status: number): boolean {
  return Number.isInteger(status) && status >= 100 && status <= 599;
}

export type StreamDirection = 'sent' | 'received';

export interface StreamTable<T> {
  readonly size: number;
  readonly open: (stream: T) => number | null;
  readonly accept: (streamId: number, stream: T) => boolean;
  readonly get: (streamId: number) => T | undefined;
  readonly finish: (streamId: number, direction: StreamDirection) => boolean;
  readonly drop: (streamId: number) => T | undefined;
  readonly dropAll: () => T[];
}

interface Entry<T> {
  readonly stream: T;
  readonly ended: Set<StreamDirection>;
}

export function createStreamTable<T>(limit: number, firstId = 1): StreamTable<T> {
  const entries = new Map<number, Entry<T>>();
  let nextId = firstId;
  const advance = (id: number): number => (id >= maxStreamId ? 1 : id + 1);
  return {
    get size() {
      return entries.size;
    },
    open: (stream) => {
      if (entries.size >= limit) return null;
      while (entries.has(nextId)) nextId = advance(nextId);
      const id = nextId;
      nextId = advance(nextId);
      entries.set(id, { stream, ended: new Set() });
      return id;
    },
    accept: (streamId, stream) => {
      if (entries.size >= limit || entries.has(streamId)) return false;
      entries.set(streamId, { stream, ended: new Set() });
      return true;
    },
    get: (streamId) => entries.get(streamId)?.stream,
    finish: (streamId, direction) => {
      const entry = entries.get(streamId);
      if (entry === undefined) return false;
      entry.ended.add(direction);
      if (entry.ended.size < 2) return false;
      entries.delete(streamId);
      return true;
    },
    drop: (streamId) => {
      const entry = entries.get(streamId);
      entries.delete(streamId);
      return entry?.stream;
    },
    dropAll: () => {
      const streams = [...entries.values()].map((entry) => entry.stream);
      entries.clear();
      return streams;
    },
  };
}

const hopByHopHeaders: ReadonlySet<string> = new Set([
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'sec-websocket-key',
  'sec-websocket-version',
  'sec-websocket-extensions',
  'sec-websocket-accept',
]);

export function forwardableHeaders(rawHeaders: readonly string[]): HeaderList {
  const pairs: [string, string][] = [];
  for (let index = 0; index + 1 < rawHeaders.length; index += 2) {
    pairs.push([rawHeaders[index] ?? '', rawHeaders[index + 1] ?? '']);
  }
  const named = new Set(
    pairs
      .filter(([name]) => name.toLowerCase() === 'connection')
      .flatMap(([, value]) => value.split(','))
      .map((name) => name.trim().toLowerCase()),
  );
  return pairs.filter(([name]) => {
    const lower = name.toLowerCase();
    return !hopByHopHeaders.has(lower) && !named.has(lower);
  });
}

export function isSendableCloseCode(code: number): boolean {
  if (code >= 3000 && code <= 4999) return true;
  return code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006;
}

export function bufferOf(data: Buffer | ArrayBuffer | readonly Buffer[]): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data as ArrayBuffer);
}

export function whenDrained(
  isDrained: () => boolean,
  then: () => void,
  intervalMs = 10,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const check = () => {
    if (isDrained()) {
      timer = null;
      then();
      return;
    }
    timer = setTimeout(check, intervalMs);
  };
  check();
  return () => {
    if (timer !== null) clearTimeout(timer);
  };
}
