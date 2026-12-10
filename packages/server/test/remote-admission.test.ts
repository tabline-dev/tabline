import type { StreamOpen } from '@tracker/relay/protocol';
import { describe, expect, it } from 'vitest';
import { createRemoteAdmission } from '../src/remote-admission.ts';

const deviceToken = 'd'.repeat(43);
const admits = createRemoteAdmission((token) => (token === deviceToken ? 3 : null));

function open(
  method: string,
  path: string,
  headers: [string, string][] = [],
  isWebSocket = false,
): StreamOpen {
  return { method, path, headers, isWebSocket };
}

const withDevice: [string, string][] = [['Authorization', `Bearer ${deviceToken}`]];

describe('admitting requests that come through the tunnel', () => {
  it('admits any request of a paired device', () => {
    expect(admits(open('GET', '/api/cards', withDevice))).toBe(true);
    expect(admits(open('PATCH', '/api/cards/1', withDevice))).toBe(true);
    expect(admits(open('GET', `/events?token=${deviceToken}`, [], true))).toBe(true);
    expect(admits(open('GET', `/term?session=s&token=${deviceToken}`, [], true))).toBe(true);
  });

  it('refuses an API request or a socket without a paired device token', () => {
    expect(admits(open('GET', '/api/cards'))).toBe(false);
    expect(admits(open('GET', '/api/cards', [['authorization', 'Bearer unknown']]))).toBe(false);
    expect(admits(open('GET', `/api/cards?token=${deviceToken}`))).toBe(false);
    expect(admits(open('GET', '/events', [], true))).toBe(false);
    expect(admits(open('GET', '/', [], true))).toBe(false);
    expect(admits(open('GET', '/term?token=unknown', [], true))).toBe(false);
  });

  it('lets anyone load the pages and files of the board app', () => {
    expect(admits(open('GET', '/pair'))).toBe(true);
    expect(admits(open('GET', '/'))).toBe(true);
    expect(admits(open('GET', '/assets/index-abc.js'))).toBe(true);
    expect(admits(open('HEAD', '/favicon.svg'))).toBe(true);
  });

  it('keeps the API and socket paths out of what anyone may load', () => {
    expect(admits(open('GET', '/api'))).toBe(false);
    expect(admits(open('GET', '/api/remote'))).toBe(false);
    expect(admits(open('GET', '/events'))).toBe(false);
    expect(admits(open('GET', '/term'))).toBe(false);
    expect(admits(open('POST', '/pair'))).toBe(false);
  });

  it('lets anyone claim a pairing code and nothing else of the API', () => {
    expect(admits(open('POST', '/api/remote/claim'))).toBe(true);
    expect(admits(open('POST', '/api/remote/claim', [['authorization', 'Bearer stale']]))).toBe(
      true,
    );
    expect(admits(open('GET', '/api/remote/claim'))).toBe(false);
    expect(admits(open('POST', '/api/remote/claim/x'))).toBe(false);
  });
});

describe('admitting a ticket download through the tunnel', () => {
  it('lets a GET of the ticket download through without a device token', () => {
    expect(admits(open('GET', '/api/files/download?ticket=abc'))).toBe(true);
    expect(admits(open('HEAD', '/api/files/download?ticket=abc'))).toBe(true);
  });

  it('keeps every other file route and method behind the device token', () => {
    expect(admits(open('POST', '/api/files/download?ticket=abc'))).toBe(false);
    expect(admits(open('GET', '/api/files/download/x'))).toBe(false);
    expect(admits(open('GET', '/api/files/1/download'))).toBe(false);
    expect(admits(open('POST', '/api/files/1/ticket'))).toBe(false);
    expect(admits(open('GET', '/api/files/download?ticket=abc', [], true))).toBe(false);
  });
});
