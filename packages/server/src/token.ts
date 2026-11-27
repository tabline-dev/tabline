import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tokenPath } from '@tracker/core';

const validToken = /^[0-9a-f]{64}$/;

export function ensureToken(home: string): string {
  mkdirSync(home, { recursive: true });
  const path = tokenPath(home);
  const existing = readTokenFile(path);
  if (existing !== null && validToken.test(existing)) {
    chmodSync(path, 0o600);
    return existing;
  }
  const token = randomBytes(32).toString('hex');
  const pending = join(home, `token.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(pending, token, { flag: 'wx', mode: 0o600 });
  renameSync(pending, path);
  return token;
}

function readTokenFile(path: string): string | null {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
