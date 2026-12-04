import { describe, expect, it } from 'vitest';
import {
  challengeMessage,
  createStreamTable,
  decodeFrame,
  encodeFrame,
  type Frame,
  forwardableHeaders,
  isOriginFormTarget,
  isSendableCloseCode,
  maxStreamId,
  TunnelProtocolError,
  whenDrained,
} from '../src/protocol.ts';

function failedStreamOf(bytes: Buffer): number | null | 'decoded' {
  try {
    decodeFrame(bytes);
    return 'decoded';
  } catch (error) {
    return error instanceof TunnelProtocolError ? error.streamId : null;
  }
}

function roundTrip(frame: Frame): Frame {
  return decodeFrame(encodeFrame(frame));
}

describe('tunnel frames', () => {
  it('lays a frame out as stream id, kind and payload', () => {
    const bytes = encodeFrame({ kind: 'data', streamId: 258, chunk: Buffer.from('hi') });
    expect([...bytes]).toEqual([0, 0, 1, 2, 2, 0x68, 0x69]);
  });

  it('carries an open frame with method, path, headers and the WebSocket flag', () => {
    const frame: Frame = {
      kind: 'open',
      streamId: 7,
      open: {
        method: 'POST',
        path: '/api/cards?x=1',
        headers: [
          ['content-type', 'application/json'],
          ['cookie', 'a=1'],
          ['cookie', 'b=2'],
        ],
        isWebSocket: false,
      },
    };
    expect(roundTrip(frame)).toEqual(frame);
  });

  it('carries a response head with status and repeated headers', () => {
    const frame: Frame = {
      kind: 'response-head',
      streamId: 1,
      head: {
        status: 201,
        headers: [
          ['set-cookie', 'a=1'],
          ['set-cookie', 'b=2'],
        ],
      },
    };
    expect(roundTrip(frame)).toEqual(frame);
  });

  it('carries body chunks byte for byte', () => {
    const chunk = Buffer.from([0, 255, 10, 13, 128]);
    expect(roundTrip({ kind: 'data', streamId: maxStreamId, chunk })).toEqual({
      kind: 'data',
      streamId: maxStreamId,
      chunk,
    });
  });

  it('carries the end of a body', () => {
    expect(roundTrip({ kind: 'end', streamId: 3 })).toEqual({ kind: 'end', streamId: 3 });
  });

  it('tells text WebSocket messages from binary ones', () => {
    const text: Frame = {
      kind: 'ws-message',
      streamId: 5,
      isBinary: false,
      payload: Buffer.from('changed'),
    };
    const binary: Frame = {
      kind: 'ws-message',
      streamId: 5,
      isBinary: true,
      payload: Buffer.from([1, 2, 3]),
    };
    expect(roundTrip(text)).toEqual(text);
    expect(roundTrip(binary)).toEqual(binary);
  });

  it('carries a WebSocket close code and reason', () => {
    const frame: Frame = { kind: 'close', streamId: 9, code: 1008, reason: 'policy' };
    expect(roundTrip(frame)).toEqual(frame);
  });

  it('carries the reason a stream was reset', () => {
    const frame: Frame = { kind: 'reset', streamId: 9, reason: 'idle' };
    expect(roundTrip(frame)).toEqual(frame);
  });

  it('refuses a frame shorter than its header', () => {
    expect(() => decodeFrame(Buffer.from([0, 0, 1]))).toThrow(TunnelProtocolError);
  });

  it('refuses an unknown kind', () => {
    expect(() => decodeFrame(Buffer.from([0, 0, 0, 1, 99]))).toThrow(TunnelProtocolError);
  });

  it('names the stream of an open frame whose target is not an origin-form path', () => {
    for (const path of ['*', 'http://x/', '//[', '/a b']) {
      const payload = Buffer.from(
        JSON.stringify({ method: 'GET', path, headers: [], isWebSocket: false }),
      );
      const bytes = Buffer.concat([Buffer.from([0, 0, 0, 9, 1]), payload]);
      expect(failedStreamOf(bytes)).toBe(9);
    }
  });

  it('names the stream of a frame of unknown kind', () => {
    expect(failedStreamOf(Buffer.from([0, 0, 0, 4, 99]))).toBe(4);
  });

  it('refuses an open frame whose payload is not a request description', () => {
    const payload = Buffer.from(JSON.stringify({ method: 'GET' }));
    expect(() => decodeFrame(Buffer.concat([Buffer.from([0, 0, 0, 1, 1]), payload]))).toThrow(
      TunnelProtocolError,
    );
  });

  it('refuses a response head whose status is out of range', () => {
    const payload = Buffer.from(JSON.stringify({ status: 99, headers: [] }));
    expect(() => decodeFrame(Buffer.concat([Buffer.from([0, 0, 0, 1, 4]), payload]))).toThrow(
      TunnelProtocolError,
    );
  });
});

describe('stream lifecycle', () => {
  it('numbers new streams from 1 and skips ids still in use', () => {
    const streams = createStreamTable<string>(4);
    expect(streams.open('a')).toBe(1);
    expect(streams.open('b')).toBe(2);
    streams.drop(1);
    expect(streams.open('c')).toBe(3);
  });

  it('wraps ids around after the largest one', () => {
    const streams = createStreamTable<string>(4, maxStreamId);
    expect(streams.open('a')).toBe(maxStreamId);
    expect(streams.open('b')).toBe(1);
  });

  it('refuses a new stream once the limit is in flight', () => {
    const streams = createStreamTable<string>(2);
    streams.open('a');
    streams.open('b');
    expect(streams.open('c')).toBeNull();
    expect(streams.size).toBe(2);
  });

  it('keeps a stream until both directions have ended', () => {
    const streams = createStreamTable<string>(4);
    const id = streams.open('a') ?? 0;
    expect(streams.finish(id, 'sent')).toBe(false);
    expect(streams.get(id)).toBe('a');
    expect(streams.finish(id, 'sent')).toBe(false);
    expect(streams.finish(id, 'received')).toBe(true);
    expect(streams.get(id)).toBeUndefined();
  });

  it('registers a stream the other end opened under its id', () => {
    const streams = createStreamTable<string>(4);
    expect(streams.accept(42, 'a')).toBe(true);
    expect(streams.accept(42, 'b')).toBe(false);
    expect(streams.get(42)).toBe('a');
  });

  it('drops a reset stream at once and hands back every stream when the tunnel goes', () => {
    const streams = createStreamTable<string>(4);
    const first = streams.open('a') ?? 0;
    streams.open('b');
    expect(streams.drop(first)).toBe('a');
    expect(streams.drop(first)).toBeUndefined();
    expect(streams.dropAll()).toEqual(['b']);
    expect(streams.size).toBe(0);
  });
});

describe('forwarded headers', () => {
  it('pairs raw headers and drops hop-by-hop ones and those named in Connection', () => {
    expect(
      forwardableHeaders([
        'Host',
        'relay.test',
        'Connection',
        'keep-alive, X-Private',
        'Keep-Alive',
        'timeout=5',
        'Transfer-Encoding',
        'chunked',
        'X-Private',
        'secret',
        'Cookie',
        'a=1',
        'Cookie',
        'b=2',
      ]),
    ).toEqual([
      ['Host', 'relay.test'],
      ['Cookie', 'a=1'],
      ['Cookie', 'b=2'],
    ]);
  });

  it('drops the WebSocket handshake headers each hop makes for itself', () => {
    expect(
      forwardableHeaders([
        'Upgrade',
        'websocket',
        'Sec-WebSocket-Key',
        'abc',
        'Sec-WebSocket-Version',
        '13',
        'Sec-WebSocket-Extensions',
        'permessage-deflate',
        'Sec-WebSocket-Accept',
        'xyz',
        'Sec-WebSocket-Protocol',
        'chat',
      ]),
    ).toEqual([['Sec-WebSocket-Protocol', 'chat']]);
  });
});

describe('WebSocket close codes', () => {
  it('passes on codes an endpoint may send and not the reserved ones', () => {
    expect([1000, 1001, 1008, 1011, 3000, 4999].every(isSendableCloseCode)).toBe(true);
    expect([999, 1004, 1005, 1006, 1015, 2000, 5000].some(isSendableCloseCode)).toBe(false);
  });
});

describe('request targets', () => {
  it('accepts origin-form paths with a query', () => {
    expect(['/', '/api/cards?x=1', '/events?token=abc'].every(isOriginFormTarget)).toBe(true);
  });

  it('refuses asterisk, absolute-form, scheme-relative and unparsable targets', () => {
    expect(
      ['*', 'http://x/', '//evil/', '//[', 'api', '', '/a b', '/a\u0000'].some(isOriginFormTarget),
    ).toBe(false);
  });
});

describe('the challenge', () => {
  it('binds the signed message to the relay host name and the nonce', () => {
    expect(challengeMessage('tracker.example', 'abc').toString()).toBe(
      'tracker-relay-agent-v2\ntracker.example\nabc',
    );
  });
});

describe('waiting for a buffer to drain', () => {
  it('runs at once when already drained and later once drained', async () => {
    let buffered = 10;
    const runs: string[] = [];
    whenDrained(
      () => true,
      () => runs.push('now'),
    );
    whenDrained(
      () => buffered === 0,
      () => runs.push('later'),
      1,
    );
    expect(runs).toEqual(['now']);
    buffered = 0;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(runs).toEqual(['now', 'later']);
  });
});
