import { describe, expect, it } from 'vitest';
import { fullAccess } from '../src/device-permissions.ts';
import {
  activeDeviceHashes,
  addDevice,
  listDevices,
  markDeviceSeen,
  replaceDeviceToken,
  revokeDevice,
  signOutDevice,
} from '../src/devices.ts';
import { DeviceNotFound } from '../src/errors.ts';
import { tempDatabase } from './temp-database.ts';

const hashOne = 'a'.repeat(64);
const hashTwo = 'b'.repeat(64);

describe('paired devices', () => {
  it('lists a paired device by name, never seen yet', () => {
    const db = tempDatabase();
    const device = addDevice(db, { name: 'iPhone Safari', tokenHash: hashOne });
    expect(listDevices(db)).toEqual([
      {
        id: device.id,
        name: 'iPhone Safari',
        createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as unknown,
        pairedAt: device.createdAt,
        lastSeenAt: null,
        signedOutAt: null,
        permissions: fullAccess,
      },
    ]);
  });

  it('keeps only the hash of the token, so the hash is what admission checks', () => {
    const db = tempDatabase();
    const device = addDevice(db, { name: 'Phone', tokenHash: hashOne });
    expect(activeDeviceHashes(db)).toEqual([{ id: device.id, tokenHash: hashOne }]);
  });

  it('records when a device was last seen', () => {
    const db = tempDatabase();
    const device = addDevice(db, { name: 'Phone', tokenHash: hashOne });
    markDeviceSeen(db, device.id);
    expect(listDevices(db)[0]?.lastSeenAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  });

  it('drops a revoked device from the list and from admission', () => {
    const db = tempDatabase();
    const kept = addDevice(db, { name: 'Tablet', tokenHash: hashTwo });
    const revoked = addDevice(db, { name: 'Phone', tokenHash: hashOne });
    revokeDevice(db, revoked.id);
    expect(listDevices(db).map((device) => device.id)).toEqual([kept.id]);
    expect(activeDeviceHashes(db)).toEqual([{ id: kept.id, tokenHash: hashTwo }]);
  });

  it('refuses to revoke a device that is unknown or already revoked', () => {
    const db = tempDatabase();
    const device = addDevice(db, { name: 'Phone', tokenHash: hashOne });
    revokeDevice(db, device.id);
    expect(() => {
      revokeDevice(db, device.id);
    }).toThrow(DeviceNotFound);
    expect(() => {
      revokeDevice(db, 999);
    }).toThrow(DeviceNotFound);
  });

  it('keeps a signed out device listed with when it signed out, but out of admission', () => {
    const db = tempDatabase();
    const kept = addDevice(db, { name: 'Tablet', tokenHash: hashTwo });
    const leaving = addDevice(db, { name: 'Phone', tokenHash: hashOne });
    signOutDevice(db, leaving.id);
    const listed = listDevices(db).find((device) => device.id === leaving.id);
    expect(listed?.signedOutAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(activeDeviceHashes(db)).toEqual([{ id: kept.id, tokenHash: hashTwo }]);
  });

  it('refuses to sign out a device that is revoked, unknown or already signed out', () => {
    const db = tempDatabase();
    const revoked = addDevice(db, { name: 'Phone', tokenHash: hashOne });
    revokeDevice(db, revoked.id);
    const signedOut = addDevice(db, { name: 'Tablet', tokenHash: hashTwo });
    signOutDevice(db, signedOut.id);
    for (const deviceId of [revoked.id, signedOut.id, 999]) {
      expect(() => {
        signOutDevice(db, deviceId);
      }).toThrow(DeviceNotFound);
    }
  });

  it('gives a device a new token under the same name and permissions, pairing it anew', () => {
    const db = tempDatabase();
    const limited = { ...fullAccess, access: 'limited' as const, canCreateSessions: false };
    const device = addDevice(db, { name: 'Phone', tokenHash: hashOne, permissions: limited });
    signOutDevice(db, device.id);
    db.prepare("UPDATE device SET paired_at = '2026-01-01T00:00:00.000Z'").run();
    replaceDeviceToken(db, device.id, hashTwo);
    const listed = listDevices(db)[0];
    expect(listed).toMatchObject({ id: device.id, name: 'Phone', permissions: limited });
    expect(listed?.signedOutAt).toBeNull();
    expect(listed?.pairedAt).not.toBe('2026-01-01T00:00:00.000Z');
    expect(listed?.lastSeenAt).toBe(listed?.pairedAt);
    expect(activeDeviceHashes(db)).toEqual([{ id: device.id, tokenHash: hashTwo }]);
  });

  it('refuses a new token for a device that was removed', () => {
    const db = tempDatabase();
    const device = addDevice(db, { name: 'Phone', tokenHash: hashOne });
    revokeDevice(db, device.id);
    expect(() => {
      replaceDeviceToken(db, device.id, hashTwo);
    }).toThrow(DeviceNotFound);
  });
});
