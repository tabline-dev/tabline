import { realpathSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { expandedHome, fullAccess } from '@tracker/core';
import {
  type DevicePermissions,
  deviceAccessLevels,
  deviceSessionReaches,
} from '@tracker/core/types';
import { deviceNameOf } from './device-access.ts';
import { HttpError, type JsonObject } from './http-json.ts';

export const sessionLimitRange = { lowest: 1, highest: 100 } as const;
export const allowedFolderLimit = 50;
export const chosenSessionLimit = 500;

function objectOf(value: unknown, field: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, `${field} must be an object`);
  }
  return value as JsonObject;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  const found = allowed.find((candidate) => candidate === value);
  if (found === undefined)
    throw new HttpError(400, `${field} must be one of ${allowed.join(', ')}`);
  return found;
}

function textList(value: unknown, field: string, limit: number): string[] {
  if (
    !Array.isArray(value) ||
    value.length > limit ||
    !value.every((item) => typeof item === 'string' && item.trim() !== '')
  ) {
    throw new HttpError(
      400,
      `${field} must be a list of at most ${String(limit)} non-empty strings`,
    );
  }
  return value.map((item: string) => item.trim());
}

function realFolderOf(typed: string, userHome: string): string {
  const expanded = expandedHome(typed, userHome);
  if (!isAbsolute(expanded)) throw new HttpError(400, `${typed} is not an absolute path`);
  try {
    if (statSync(expanded).isDirectory()) return realpathSync(expanded);
  } catch {
    throw new HttpError(400, `${typed} does not exist`);
  }
  throw new HttpError(400, `${typed} is not a folder`);
}

function sessionLimitOf(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < sessionLimitRange.lowest ||
    value > sessionLimitRange.highest
  ) {
    throw new HttpError(
      400,
      `sessionLimit must be empty or a whole number from ${String(sessionLimitRange.lowest)} to ${String(sessionLimitRange.highest)}`,
    );
  }
  return value;
}

export function devicePermissionsOf(value: unknown, userHome: string): DevicePermissions {
  const body = objectOf(value, 'permissions');
  if (oneOf(body['access'], deviceAccessLevels, 'access') === 'full') return fullAccess;
  const canCreateSessions = body['canCreateSessions'];
  if (typeof canCreateSessions !== 'boolean') {
    throw new HttpError(400, 'canCreateSessions must be true or false');
  }
  const sees = oneOf(body['sees'], deviceSessionReaches, 'sees');
  return {
    access: 'limited',
    sees,
    selectedSessionIds:
      sees === 'selected'
        ? textList(body['selectedSessionIds'] ?? [], 'selectedSessionIds', chosenSessionLimit)
        : [],
    canCreateSessions,
    allowedFolders: canCreateSessions
      ? textList(body['allowedFolders'] ?? [], 'allowedFolders', allowedFolderLimit).map((folder) =>
          realFolderOf(folder, userHome),
        )
      : [],
    sessionLimit: canCreateSessions ? sessionLimitOf(body['sessionLimit']) : null,
  };
}

export function pairingNameOf(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  return deviceNameOf(value);
}
