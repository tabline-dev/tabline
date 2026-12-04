import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { telegramAccountPath, telegramFolder } from '@tracker/core';
import { isJsonObject } from '../http-json.ts';

export interface StoredTelegramAccount {
  readonly apiId: number;
  readonly apiHash: string;
  readonly session: string;
  readonly userId: string;
  readonly username: string | null;
  readonly phone: string | null;
}

export function readTelegramAccount(home: string): StoredTelegramAccount | null {
  let raw: string;
  try {
    raw = readFileSync(telegramAccountPath(home), 'utf8');
  } catch {
    return null;
  }
  keepOwnerOnly(home);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return isStoredTelegramAccount(parsed) ? parsed : null;
}

function isStoredTelegramAccount(value: unknown): value is StoredTelegramAccount {
  if (!isJsonObject(value)) return false;
  const textOrNull = (field: unknown) => typeof field === 'string' || field === null;
  return (
    typeof value['apiId'] === 'number' &&
    typeof value['apiHash'] === 'string' &&
    typeof value['session'] === 'string' &&
    typeof value['userId'] === 'string' &&
    textOrNull(value['username']) &&
    textOrNull(value['phone'])
  );
}

function keepOwnerOnly(home: string): void {
  restrictMode(telegramFolder(home), 0o700);
  restrictMode(telegramAccountPath(home), 0o600);
}

function restrictMode(path: string, mode: number): void {
  try {
    if ((statSync(path).mode & 0o777) !== mode) chmodSync(path, mode);
  } catch {
    return;
  }
}

export function writeTelegramAccount(home: string, account: StoredTelegramAccount): void {
  const folder = telegramFolder(home);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  const path = telegramAccountPath(home);
  const draft = `${path}.${String(process.pid)}.draft`;
  writeFileSync(draft, JSON.stringify(account), { mode: 0o600 });
  chmodSync(draft, 0o600);
  renameSync(draft, path);
}

export function deleteTelegramAccount(home: string): void {
  rmSync(telegramAccountPath(home), { force: true });
}
