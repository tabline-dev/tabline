import type { ListedDevice } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { deviceStateOf, deviceStatusOf } from '../src/workbench/device-state.ts';

const pairedAt = '2026-12-01T10:00:00.000Z';
const minute = 60_000;
const day = 24 * 60 * minute;
const after = (ms: number) => Date.parse(pairedAt) + ms;
const at = (ms: number) => new Date(after(ms)).toISOString();

const device: ListedDevice = {
  id: 1,
  name: 'Phone',
  createdAt: pairedAt,
  pairedAt,
  lastSeenAt: null,
  signedOutAt: null,
  linkExpiresAt: null,
  permissions: {
    access: 'full',
    sees: 'own',
    selectedSessionIds: [],
    canCreateSessions: true,
    allowedFolders: [],
    sessionLimit: null,
  },
};

describe('the state of a paired device', () => {
  it('is active while it was seen within the last fourteen days', () => {
    const seen = { ...device, lastSeenAt: at(day) };
    expect(deviceStateOf(seen, after(15 * day - 1))).toBe('active');
    expect(deviceStateOf(seen, after(15 * day))).toBe('inactive');
  });

  it('is active for a day after pairing even when it was never seen after its first minute', () => {
    const seenOnce = { ...device, lastSeenAt: at(minute) };
    expect(deviceStateOf(seenOnce, after(day))).toBe('active');
    expect(deviceStateOf(seenOnce, after(day + 1))).toBe('inactive');
    expect(deviceStateOf(device, after(day))).toBe('active');
    expect(deviceStateOf(device, after(day + 1))).toBe('inactive');
  });

  it('counts a device seen after its first minute as used', () => {
    const used = { ...device, lastSeenAt: at(minute + 1) };
    expect(deviceStateOf(used, after(2 * day))).toBe('active');
  });

  it('is signed out once it signed out, whenever it was seen', () => {
    const signedOut = { ...device, lastSeenAt: at(day), signedOutAt: at(day) };
    expect(deviceStateOf(signedOut, after(day + minute))).toBe('signed-out');
  });

  it('waits on a new link while one is open, before anything else', () => {
    const waiting = {
      ...device,
      signedOutAt: at(day),
      linkExpiresAt: at(30 * day),
    };
    expect(deviceStateOf(waiting, after(30 * day - 1))).toBe('link-pending');
    expect(deviceStateOf(waiting, after(30 * day + 1))).toBe('signed-out');
  });
});

describe('how a device state is shown', () => {
  it('names each state with its tone', () => {
    expect(deviceStatusOf('active')).toEqual({ tone: 'on', label: 'Active' });
    expect(deviceStatusOf('inactive')).toEqual({ tone: 'off', label: 'Inactive' });
    expect(deviceStatusOf('signed-out')).toEqual({ tone: 'off', label: 'Signed out' });
    expect(deviceStatusOf('link-pending')).toEqual({ tone: 'pending', label: 'Link pending' });
  });
});
