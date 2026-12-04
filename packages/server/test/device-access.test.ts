import { createHash } from 'node:crypto';
import { databasePath, listDevices, openDatabase } from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createDeviceAccess, type DeviceAccess } from '../src/device-access.ts';
import { HttpError } from '../src/http-json.ts';
import { tempHome } from './harness.ts';

interface Clock {
  readonly now: () => number;
  readonly advance: (ms: number) => void;
}

function fakeClock(): Clock {
  let current = Date.parse('2026-12-04T10:00:00Z');
  return {
    now: () => current,
    advance: (ms) => {
      current += ms;
    },
  };
}

function deviceAccess(clock = fakeClock()) {
  const db = openDatabase(databasePath(tempHome()));
  onTestFinished(() => {
    db.close();
  });
  return { db, clock, devices: createDeviceAccess({ db, now: clock.now }) };
}

function refusalOf(attempt: () => unknown): { status: number; message: string } {
  try {
    attempt();
  } catch (error) {
    if (error instanceof HttpError) return { status: error.status, message: error.message };
    throw error;
  }
  throw new Error('The attempt was not refused');
}

function claimWithWrongCode(devices: DeviceAccess): { status: number; message: string } {
  return refusalOf(() => devices.claim('not-a-code', 'Phone'));
}

describe('pairing a device with a one-time code', () => {
  it('gives a 128-bit code that expires in five minutes', () => {
    const { devices, clock } = deviceAccess();
    const pairing = devices.startPairing();
    expect(Buffer.from(pairing.code, 'base64url')).toHaveLength(16);
    expect(Date.parse(pairing.expiresAt) - clock.now()).toBe(5 * 60_000);
  });

  it('trades the code for a 256-bit token whose hash alone is stored', () => {
    const { devices, db } = deviceAccess();
    const token = devices.claim(devices.startPairing().code, 'iPhone Safari');
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    const stored = db.prepare('SELECT name, token_hash FROM device').all();
    expect(stored).toEqual([
      { name: 'iPhone Safari', token_hash: createHash('sha256').update(token).digest('hex') },
    ]);
    expect(devices.deviceOfToken(token)).toBe(listDevices(db)[0]?.id);
  });

  it('accepts a code only once', () => {
    const { devices } = deviceAccess();
    const { code } = devices.startPairing();
    devices.claim(code, 'Phone');
    expect(refusalOf(() => devices.claim(code, 'Phone'))).toEqual({
      status: 403,
      message: 'This pairing link is no longer valid',
    });
  });

  it('refuses a code after its five minutes', () => {
    const { devices, clock } = deviceAccess();
    const { code } = devices.startPairing();
    clock.advance(5 * 60_000 + 1);
    expect(refusalOf(() => devices.claim(code, 'Phone')).status).toBe(403);
  });

  it('uses up the code even when the name is refused', () => {
    const { devices } = deviceAccess();
    const { code } = devices.startPairing();
    expect(refusalOf(() => devices.claim(code, '   ')).status).toBe(400);
    expect(refusalOf(() => devices.claim(code, 'Phone')).status).toBe(403);
  });

  it('answers failed claims beyond ten within fifteen minutes as too many, then as invalid again', () => {
    const { devices, clock } = deviceAccess();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(claimWithWrongCode(devices).status).toBe(403);
    }
    expect(claimWithWrongCode(devices).status).toBe(429);
    clock.advance(15 * 60_000 + 1);
    expect(claimWithWrongCode(devices).status).toBe(403);
  });

  it('pairs with a fresh code while the failure limit is reached', () => {
    const { devices } = deviceAccess();
    for (let attempt = 0; attempt < 12; attempt += 1) claimWithWrongCode(devices);
    expect(claimWithWrongCode(devices).status).toBe(429);
    expect(devices.claim(devices.startPairing().code, 'Phone')).not.toBe('');
  });

  it('refuses an expired code as too many while the failure limit is reached', () => {
    const { devices, clock } = deviceAccess();
    const { code } = devices.startPairing();
    for (let attempt = 0; attempt < 10; attempt += 1) claimWithWrongCode(devices);
    clock.advance(5 * 60_000 + 1);
    expect(refusalOf(() => devices.claim(code, 'Phone')).status).toBe(429);
  });

  it('forgets failures older than fifteen minutes', () => {
    const { devices, clock } = deviceAccess();
    for (let attempt = 0; attempt < 9; attempt += 1) claimWithWrongCode(devices);
    clock.advance(15 * 60_000 + 1);
    claimWithWrongCode(devices);
    expect(devices.claim(devices.startPairing().code, 'Phone')).not.toBe('');
  });
});

describe('recognising a paired device', () => {
  it('does not recognise an unknown or revoked token', () => {
    const { devices, db } = deviceAccess();
    const token = devices.claim(devices.startPairing().code, 'Phone');
    expect(devices.deviceOfToken('x'.repeat(43))).toBeNull();
    expect(devices.deviceOfToken('')).toBeNull();
    const id = listDevices(db)[0]?.id ?? 0;
    devices.revoke(id);
    expect(devices.deviceOfToken(token)).toBeNull();
  });

  it('writes last seen at most once a minute per device', () => {
    const { devices, db, clock } = deviceAccess();
    devices.claim(devices.startPairing().code, 'Phone');
    const id = listDevices(db)[0]?.id ?? 0;
    const lastSeen = () =>
      db.prepare('SELECT last_seen_at FROM device WHERE id = ?').get(id)?.['last_seen_at'];
    devices.noteSeen(id);
    const first = lastSeen();
    expect(first).not.toBeNull();
    db.prepare('UPDATE device SET last_seen_at = NULL').run();
    clock.advance(59_000);
    devices.noteSeen(id);
    expect(lastSeen()).toBeNull();
    clock.advance(1000);
    devices.noteSeen(id);
    expect(lastSeen()).not.toBeNull();
  });
});
