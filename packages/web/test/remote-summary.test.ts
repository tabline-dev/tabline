import type { RemoteView } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { remoteSummaryOf } from '../src/workbench/remote-summary.ts';

const unset: RemoteView = {
  configured: false,
  enabled: false,
  relayUrl: null,
  tunnel: 'off',
  lastError: null,
  viewer: 'local',
};

const connected: RemoteView = {
  ...unset,
  configured: true,
  enabled: true,
  relayUrl: 'https://relay.example',
  tunnel: 'connected',
};

describe('remoteSummaryOf', () => {
  it('says nothing until something has loaded', () => {
    expect(remoteSummaryOf({ remote: null, deviceCount: null, telegram: null })).toBeNull();
  });

  it('says nothing is set up when neither the relay nor Telegram is', () => {
    expect(remoteSummaryOf({ remote: unset, deviceCount: null, telegram: 'signed-out' })).toBe(
      'Nothing is set up yet.',
    );
  });

  it('waits for Telegram before saying nothing is set up', () => {
    expect(remoteSummaryOf({ remote: unset, deviceCount: null, telegram: null })).toBeNull();
  });

  it('names the relay state, the paired devices and Telegram in one line', () => {
    expect(remoteSummaryOf({ remote: connected, deviceCount: 2, telegram: 'signed-in' })).toBe(
      'Relay connected · 2 devices · Telegram on',
    );
  });

  it('counts a single device in the singular and leaves out no devices', () => {
    expect(remoteSummaryOf({ remote: connected, deviceCount: 1, telegram: 'signed-out' })).toBe(
      'Relay connected · 1 device',
    );
    expect(remoteSummaryOf({ remote: connected, deviceCount: 0, telegram: 'signed-out' })).toBe(
      'Relay connected',
    );
  });

  it.each([
    ['off', 'Relay off'],
    ['connecting', 'Relay connecting'],
    ['reconnecting', 'Relay reconnecting'],
  ] as const)('names a %s tunnel', (tunnel, line) => {
    expect(
      remoteSummaryOf({ remote: { ...connected, tunnel }, deviceCount: null, telegram: null }),
    ).toBe(line);
  });

  it('ignores devices left over from a relay that is no longer set up', () => {
    expect(remoteSummaryOf({ remote: unset, deviceCount: 3, telegram: 'signed-in' })).toBe(
      'Telegram on',
    );
  });

  it.each([
    ['awaiting-code', 'Telegram signing in'],
    ['awaiting-password', 'Telegram signing in'],
    ['session-expired', 'Telegram signed out'],
  ] as const)('names Telegram while it is %s', (telegram, line) => {
    expect(remoteSummaryOf({ remote: unset, deviceCount: null, telegram })).toBe(line);
  });
});
