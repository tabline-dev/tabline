import type { Device, PairingLink } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { pairedWith } from '../src/components/DevicePairing.tsx';

const pairing: PairingLink = {
  code: 'abc',
  url: 'https://tracker.example/pair#abc',
  expiresAt: '2026-12-20T10:05:00.000Z',
};

const device: Device = {
  id: 1,
  name: 'Phone',
  createdAt: '2026-12-01T09:30:00.000Z',
  pairedAt: '2026-12-01T09:30:00.000Z',
  lastSeenAt: null,
  signedOutAt: null,
  permissions: {
    access: 'full',
    sees: 'own',
    selectedSessionIds: [],
    canCreateSessions: true,
    allowedFolders: [],
    sessionLimit: null,
  },
};

describe('telling that a pairing link was claimed', () => {
  it('sees a new device row created after the link was made when no device is named', () => {
    expect(pairedWith(pairing, [device])).toBe(false);
    expect(pairedWith(pairing, [{ ...device, createdAt: '2026-12-20T10:01:00.000Z' }])).toBe(true);
  });

  it('ignores a re-pair of an older device when no device is named', () => {
    expect(pairedWith(pairing, [{ ...device, pairedAt: '2026-12-20T10:01:00.000Z' }])).toBe(false);
  });

  it('sees a re-pair of the named device and no one else', () => {
    const repaired = { ...device, pairedAt: '2026-12-20T10:01:00.000Z' };
    expect(pairedWith(pairing, [repaired], 1)).toBe(true);
    expect(pairedWith(pairing, [repaired], 2)).toBe(false);
    expect(pairedWith(pairing, [device], 1)).toBe(false);
  });
});
