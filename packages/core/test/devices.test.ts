import { describe, expect, it } from 'vitest';
import { fullAccess } from '../src/device-permissions.ts';
import {
  activeDeviceHashes,
  addDevice,
  listDevices,
  markDeviceSeen,
  revokeDevice,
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
        lastSeenAt: null,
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
});
