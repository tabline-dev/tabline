import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RemoteConfigInvalid } from './errors.ts';

export interface RemoteConfig {
  readonly relayUrl: string;
  readonly privateKey: string;
  readonly publicKey: string;
  readonly enabled: boolean;
}

export function remoteConfigPath(home: string): string {
  return join(home, 'remote.json');
}

export function readRemoteConfig(home: string): RemoteConfig | null {
  const path = remoteConfigPath(home);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RemoteConfigInvalid(path);
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('relayUrl' in parsed) ||
    !('privateKey' in parsed) ||
    !('publicKey' in parsed) ||
    !('enabled' in parsed) ||
    typeof parsed.relayUrl !== 'string' ||
    typeof parsed.privateKey !== 'string' ||
    typeof parsed.publicKey !== 'string' ||
    typeof parsed.enabled !== 'boolean'
  ) {
    throw new RemoteConfigInvalid(path);
  }
  return {
    relayUrl: parsed.relayUrl,
    privateKey: parsed.privateKey,
    publicKey: parsed.publicKey,
    enabled: parsed.enabled,
  };
}

export function writeRemoteConfig(home: string, config: RemoteConfig): void {
  mkdirSync(home, { recursive: true });
  const pending = join(home, `remote.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(pending, `${JSON.stringify(config, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  renameSync(pending, remoteConfigPath(home));
}

export function forgetRemoteConfig(home: string): boolean {
  const path = remoteConfigPath(home);
  try {
    rmSync(path);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}
