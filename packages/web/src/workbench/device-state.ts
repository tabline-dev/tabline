import type { ListedDevice } from '@tracker/core/types';
import type { StatusTone } from './remote-status.ts';

export type DeviceState = 'active' | 'inactive' | 'signed-out' | 'link-pending';

const minute = 60_000;
const day = 24 * 60 * minute;
export const firstMinuteMs = minute;
export const unusedAfterMs = day;
export const idleAfterMs = 14 * day;

function wasUsed(device: ListedDevice): boolean {
  return (
    device.lastSeenAt !== null &&
    Date.parse(device.lastSeenAt) - Date.parse(device.pairedAt) > firstMinuteMs
  );
}

function isInactive(device: ListedDevice, now: number): boolean {
  if (!wasUsed(device)) return now - Date.parse(device.pairedAt) > unusedAfterMs;
  return now - Date.parse(device.lastSeenAt ?? device.pairedAt) >= idleAfterMs;
}

export function deviceStateOf(device: ListedDevice, now: number): DeviceState {
  if (device.linkExpiresAt !== null && Date.parse(device.linkExpiresAt) > now) {
    return 'link-pending';
  }
  if (device.signedOutAt !== null) return 'signed-out';
  return isInactive(device, now) ? 'inactive' : 'active';
}

export interface DeviceStatus {
  readonly tone: StatusTone;
  readonly label: string;
}

const statuses: Readonly<Record<DeviceState, DeviceStatus>> = {
  active: { tone: 'on', label: 'Active' },
  inactive: { tone: 'off', label: 'Inactive' },
  'signed-out': { tone: 'off', label: 'Signed out' },
  'link-pending': { tone: 'pending', label: 'Link pending' },
};

export function deviceStatusOf(state: DeviceState): DeviceStatus {
  return statuses[state];
}
