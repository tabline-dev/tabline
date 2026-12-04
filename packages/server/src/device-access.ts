import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Duplex } from 'node:stream';
import {
  activeDeviceHashes,
  addDevice,
  listDevices,
  markDeviceSeen,
  revokeDevice,
} from '@tracker/core';
import type { Device } from '@tracker/core/types';
import { HttpError } from './http-json.ts';

export const pairingMs = 5 * 60_000;
export const claimFailureWindowMs = 15 * 60_000;
export const claimFailureLimit = 10;
export const seenEveryMs = 60_000;
export const deviceNameLimit = 60;
export const stalePairingLink = 'This pairing link is no longer valid';

export interface Pairing {
  readonly code: string;
  readonly expiresAt: string;
}

export interface DeviceAccessOptions {
  readonly db: DatabaseSync;
  readonly now?: () => number;
}

export interface DeviceAccess {
  readonly startPairing: () => Pairing;
  readonly claim: (code: string, name: unknown) => string;
  readonly deviceOfToken: (token: string) => number | null;
  readonly noteSeen: (deviceId: number) => void;
  readonly list: () => Device[];
  readonly revoke: (deviceId: number) => void;
  readonly holdSocket: (deviceId: number, socket: Duplex) => void;
}

export function hashOfToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createDeviceAccess(options: DeviceAccessOptions): DeviceAccess {
  const { db } = options;
  const now = options.now ?? Date.now;
  const pairings = new Map<string, number>();
  let failures: number[] = [];
  const lastSeenWrites = new Map<number, number>();
  const sockets = new Map<number, Set<Duplex>>();

  const forgetExpired = () => {
    const current = now();
    for (const [code, expiresAt] of pairings) {
      if (expiresAt < current) pairings.delete(code);
    }
    failures = failures.filter((at) => current - at <= claimFailureWindowMs);
  };

  const takeCode = (code: string): boolean => {
    const expiresAt = pairings.get(code);
    pairings.delete(code);
    return expiresAt !== undefined && expiresAt >= now();
  };

  return {
    startPairing: () => {
      forgetExpired();
      const code = randomBytes(16).toString('base64url');
      const expiresAt = now() + pairingMs;
      pairings.set(code, expiresAt);
      return { code, expiresAt: new Date(expiresAt).toISOString() };
    },
    claim: (code, name) => {
      forgetExpired();
      if (!takeCode(code)) {
        if (failures.length >= claimFailureLimit) {
          throw new HttpError(429, 'Too many failed pairing attempts; try again later');
        }
        failures.push(now());
        throw new HttpError(403, stalePairingLink);
      }
      const token = randomBytes(32).toString('base64url');
      addDevice(db, { name: deviceNameOf(name), tokenHash: hashOfToken(token) });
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
    list: () => listDevices(db),
    revoke: (deviceId) => {
      revokeDevice(db, deviceId);
      lastSeenWrites.delete(deviceId);
      const held = sockets.get(deviceId);
      sockets.delete(deviceId);
      for (const socket of held ?? []) socket.destroy();
    },
    holdSocket: (deviceId, socket) => {
      const held = sockets.get(deviceId) ?? new Set<Duplex>();
      sockets.set(deviceId, held);
      held.add(socket);
      socket.once('close', () => {
        held.delete(socket);
        if (held.size === 0 && sockets.get(deviceId) === held) sockets.delete(deviceId);
      });
    },
  };
}

function deviceNameOf(name: unknown): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  if (trimmed === '') throw new HttpError(400, 'Give the device a name');
  if (trimmed.length > deviceNameLimit) {
    throw new HttpError(400, `A device name has at most ${String(deviceNameLimit)} characters`);
  }
  return trimmed;
}
