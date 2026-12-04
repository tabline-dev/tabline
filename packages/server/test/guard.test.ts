import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createGuard, refusalOf } from '../src/guard.ts';

const token = 't'.repeat(64);
const mark = 'm'.repeat(64);
const guard = createGuard('127.0.0.1', 4477, token, [], mark);

function requestWith(headers: Record<string, string>, url = '/api/cards'): IncomingMessage {
  return { headers: { host: '127.0.0.1:4477', ...headers }, url } as unknown as IncomingMessage;
}

describe('the board guard', () => {
  it('accepts the board token on a local request', () => {
    expect(refusalOf(guard, requestWith({ authorization: `Bearer ${token}` }), 'credentials')).toBe(
      null,
    );
  });

  it('refuses the board token on a request that came through the tunnel', () => {
    const tunnelled = { 'x-trk-tunnel': mark };
    expect(
      refusalOf(
        guard,
        requestWith({ ...tunnelled, authorization: `Bearer ${token}` }),
        'credentials',
      ),
    ).toBe('unauthorized');
    expect(
      refusalOf(guard, requestWith(tunnelled, `/events?token=${token}`), 'credentials-or-query'),
    ).toBe('unauthorized');
  });

  it('serves pages that need no token through the tunnel', () => {
    expect(refusalOf(guard, requestWith({ 'x-trk-tunnel': mark }, '/'), 'none')).toBe(null);
  });

  it('refuses a request whose tunnel mark is not this board process mark', () => {
    expect(
      refusalOf(
        guard,
        requestWith({ 'x-trk-tunnel': 'forged', authorization: `Bearer ${token}` }),
        'none',
      ),
    ).toBe('forbidden');
  });
});
