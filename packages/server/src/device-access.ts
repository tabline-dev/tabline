import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Duplex } from 'node:stream';
import {
  activeDeviceHashes,
  addDevice,
  DeviceNotFound,
  fullAccess,
  isTracked,
  listDevices,
  markDeviceSeen,
  renameDevice,
  replaceDeviceToken,
  revokeDevice,
  setDevicePermissions,
  signOutDevice,
} from '@tracker/core';
import type { DevicePermissions, ListedDevice } from '@tracker/core/types';
import { HttpError } from './http-json.ts';

export const pairingMs = 5 * 60_000;
export const claimFailureWindowMs = 15 * 60_000;
export const claimFailureLimit = 10;
export const seenEveryMs = 60_000;
export const deviceNameLimit = 60;
export const stalePairingLink =
  "This pairing link was already used or has expired. Ask the board's owner for a new link.";

export interface Pairing {
  readonly code: string;
  readonly expiresAt: string;
}

export interface PairingProfile {
  readonly name: string | null;
  readonly permissions: DevicePermissions;
}

type WaitingPairing =
  | (PairingProfile & { readonly kind: 'new'; readonly expiresAt: number })
  | { readonly kind: 'again'; readonly deviceId: number; readonly expiresAt: number };

interface HeldSocket {
  readonly socket: Duplex;
  readonly isAllowed: () => boolean;
}

export const fullAccessPairing: PairingProfile = { name: null, permissions: fullAccess };

export interface DeviceAccessOptions {
  readonly db: DatabaseSync;
  readonly beforeSocketCheck?: (deviceId: number) => void;
  readonly now?: () => number;
}

export interface DeviceAccess {
  readonly startPairing: (profile?: PairingProfile) => Pairing;
  readonly startRepairing: (deviceId: number) => Pairing;
  readonly claim: (code: string, name: unknown) => string;
  readonly deviceOfToken: (token: string) => number | null;
  readonly noteSeen: (deviceId: number) => void;
  readonly list: () => ListedDevice[];
  readonly revoke: (deviceId: number) => void;
  readonly signOut: (deviceId: number) => void;
  readonly rename: (deviceId: number, name: unknown) => ListedDevice;
  readonly setPermissions: (deviceId: number, permissions: DevicePermissions) => ListedDevice;
  readonly holdSocket: (deviceId: number, socket: Duplex, isAllowed: () => boolean) => void;
}

export function hashOfToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createDeviceAccess(options: DeviceAccessOptions): DeviceAccess {
  const { db } = options;
  const now = options.now ?? Date.now;
  const pairings = new Map<string, WaitingPairing>();
  let failures: number[] = [];
  const lastSeenWrites = new Map<number, number>();
  const sockets = new Map<number, Set<HeldSocket>>();

  const forgetExpired = () => {
    const current = now();
    for (const [code, pairing] of pairings) {
      if (pairing.expiresAt < current) pairings.delete(code);
    }
    failures = failures.filter((at) => current - at <= claimFailureWindowMs);
  };

  const takeCode = (code: string): WaitingPairing | null => {
    const pairing = pairings.get(code);
    pairings.delete(code);
    return pairing !== undefined && pairing.expiresAt >= now() ? pairing : null;
  };

  const refuseClaim = (): never => {
    if (failures.length >= claimFailureLimit) {
      throw new HttpError(429, 'Too many failed pairing attempts; try again later');
    }
    failures.push(now());
    throw new HttpError(403, stalePairingLink);
  };

  const waitFor = (pairing: WaitingPairing): Pairing => {
    const code = randomBytes(16).toString('base64url');
    pairings.set(code, pairing);
    return { code, expiresAt: new Date(pairing.expiresAt).toISOString() };
  };

  const forgetLinksOf = (deviceId: number) => {
    for (const [code, pairing] of pairings) {
      if (pairing.kind === 'again' && pairing.deviceId === deviceId) pairings.delete(code);
    }
  };

  const linkExpiryOf = (deviceId: number): string | null => {
    const current = now();
    for (const pairing of pairings.values()) {
      if (
        pairing.kind === 'again' &&
        pairing.deviceId === deviceId &&
        pairing.expiresAt >= current
      ) {
        return new Date(pairing.expiresAt).toISOString();
      }
    }
    return null;
  };

  const closeSockets = (deviceId: number) => {
    lastSeenWrites.delete(deviceId);
    const held = sockets.get(deviceId);
    sockets.delete(deviceId);
    for (const { socket } of held ?? []) socket.destroy();
  };

  const listedDevice = (deviceId: number): ListedDevice => {
    const device = list().find((listed) => listed.id === deviceId);
    if (device === undefined) throw new DeviceNotFound(deviceId);
    return device;
  };
  const list = (): ListedDevice[] =>
    listDevices(db).map((device) => ({ ...device, linkExpiresAt: linkExpiryOf(device.id) }));

  const pairAgain = (deviceId: number): string => {
    const token = randomBytes(32).toString('base64url');
    try {
      replaceDeviceToken(db, deviceId, hashOfToken(token));
    } catch (error) {
      if (error instanceof DeviceNotFound) return refuseClaim();
      throw error;
    }
    closeSockets(deviceId);
    return token;
  };

  return {
    startPairing: (profile = fullAccessPairing) => {
      forgetExpired();
      return waitFor({ ...profile, kind: 'new', expiresAt: now() + pairingMs });
    },
    startRepairing: (deviceId) => {
      forgetExpired();
      if (!listDevices(db).some((device) => device.id === deviceId)) {
        throw new DeviceNotFound(deviceId);
      }
      forgetLinksOf(deviceId);
      return waitFor({ kind: 'again', deviceId, expiresAt: now() + pairingMs });
    },
    claim: (code, name) => {
      forgetExpired();
      const pairing = takeCode(code);
      if (pairing === null) return refuseClaim();
      if (pairing.kind === 'again') return pairAgain(pairing.deviceId);
      const token = randomBytes(32).toString('base64url');
      addDevice(db, {
        name: pairing.name ?? deviceNameOf(name),
        tokenHash: hashOfToken(token),
        permissions: {
          ...pairing.permissions,
          selectedSessionIds: pairing.permissions.selectedSessionIds.filter((sessionId) =>
            isTracked(db, sessionId),
          ),
        },
      });
      return token;
    },
    deviceOfToken: (token) => {
      if (token === '') return null;
      const presented = Buffer.from(hashOfToken(token), 'hex');
      let found: number | null = null;
      for (const device of activeDeviceHashes(db)) {
        const stored = Buffer.from(device.tokenHash, 'hex');
        if (stored.length === presented.length && timingSafeEqual(stored, presented)) {
          found = device.id;
        }
      }
      return found;
    },
    noteSeen: (deviceId) => {
      const current = now();
      const written = lastSeenWrites.get(deviceId);
      if (written !== undefined && current - written < seenEveryMs) return;
      lastSeenWrites.set(deviceId, current);
      markDeviceSeen(db, deviceId);
    },
    list,
    revoke: (deviceId) => {
      revokeDevice(db, deviceId);
      forgetLinksOf(deviceId);
      closeSockets(deviceId);
    },
    signOut: (deviceId) => {
      signOutDevice(db, deviceId);
      closeSockets(deviceId);
    },
    rename: (deviceId, name) => {
      renameDevice(db, deviceId, deviceNameOf(name));
      return listedDevice(deviceId);
    },
    setPermissions: (deviceId, permissions) => {
      setDevicePermissions(db, deviceId, permissions);
      options.beforeSocketCheck?.(deviceId);
      for (const held of sockets.get(deviceId) ?? []) {
        if (!held.isAllowed()) held.socket.destroy();
      }
      return listedDevice(deviceId);
    },
    holdSocket: (deviceId, socket, isAllowed) => {
      const held = sockets.get(deviceId) ?? new Set<HeldSocket>();
      sockets.set(deviceId, held);
      const entry = { socket, isAllowed };
      held.add(entry);
      socket.once('close', () => {
        held.delete(entry);
        if (held.size === 0 && sockets.get(deviceId) === held) sockets.delete(deviceId);
      });
    },
  };
}

export function deviceNameOf(name: unknown): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed === '') throw new HttpError(400, 'Give the device a name');
  if (trimmed.length > deviceNameLimit) {
    throw new HttpError(400, `A device name has at most ${String(deviceNameLimit)} characters`);
  }
  return trimmed;
}
