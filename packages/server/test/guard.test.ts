import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createGuard, requesterOf } from '../src/guard.ts';

const token = 't'.repeat(64);
const mark = 'm'.repeat(64);
const deviceToken = 'd'.repeat(43);
const guard = createGuard('127.0.0.1', 4477, token, [], mark, (presented) =>
  presented === deviceToken ? 7 : null,
);
const tunnelled = { 'x-tabline-tunnel': mark };

function requestWith(headers: Record<string, string>, url = '/api/cards'): IncomingMessage {
  return { headers: { host: '127.0.0.1:4477', ...headers }, url } as unknown as IncomingMessage;
}

describe('the board guard', () => {
  it('accepts the board token on a local request', () => {
    expect(requesterOf(guard, requestWith({ authorization: `Bearer ${token}` }), false)).toEqual({
      kind: 'local',
      signedIn: true,
    });
  });

  it('takes a local request without the board token as not signed in', () => {
    expect(requesterOf(guard, requestWith({ authorization: 'Bearer wrong' }), false)).toEqual({
      kind: 'local',
      signedIn: false,
    });
  });

  it('refuses the board token on a request that came through the tunnel', () => {
    expect(
      requesterOf(guard, requestWith({ ...tunnelled, authorization: `Bearer ${token}` }), false),
    ).toEqual({ kind: 'remote', deviceId: null });
    expect(requesterOf(guard, requestWith(tunnelled, `/events?token=${token}`), true)).toEqual({
      kind: 'remote',
      deviceId: null,
    });
  });

  it('recognises a paired device token on a request that came through the tunnel', () => {
    expect(
      requesterOf(
        guard,
        requestWith({ ...tunnelled, authorization: `Bearer ${deviceToken}` }),
        false,
      ),
    ).toEqual({ kind: 'remote', deviceId: 7 });
    expect(
      requesterOf(guard, requestWith(tunnelled, `/events?token=${deviceToken}`), true),
    ).toEqual({ kind: 'remote', deviceId: 7 });
  });

  it('reads a token from the query only where sockets need it', () => {
    expect(
      requesterOf(guard, requestWith(tunnelled, `/api/cards?token=${deviceToken}`), false),
    ).toEqual({ kind: 'remote', deviceId: null });
  });

  it('never takes a device token for the board token on a local request', () => {
    expect(
      requesterOf(guard, requestWith({ authorization: `Bearer ${deviceToken}` }), false),
    ).toEqual({ kind: 'local', signedIn: false });
  });

  it('refuses a request whose tunnel mark is not this board process mark', () => {
    expect(
      requesterOf(
        guard,
        requestWith({ 'x-tabline-tunnel': 'forged', authorization: `Bearer ${deviceToken}` }),
        false,
      ),
    ).toEqual({ kind: 'refused' });
  });

  it('refuses a request for another host or from a foreign origin', () => {
    expect(requesterOf(guard, requestWith({ host: 'evil.example' }), false)).toEqual({
      kind: 'refused',
    });
    expect(requesterOf(guard, requestWith({ origin: 'https://evil.example' }), false)).toEqual({
      kind: 'refused',
    });
  });
});
