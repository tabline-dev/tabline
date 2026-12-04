import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HostKeyView, RelayServerSettings } from '@tracker/core/types';
import { isDomainName, isServerAddress, isSshUser } from './server-fields.ts';

export interface StoredHostKey extends HostKeyView {
  readonly key: string;
}

export interface StoredRelayServer extends RelayServerSettings {
  readonly hostKey: StoredHostKey | null;
}

export class RelayServerSettingsInvalid extends Error {
  constructor(path: string) {
    super(`${path} is not valid server settings; save them again in Settings → Remote access`);
    this.name = new.target.name;
  }
}

export function serverSettingsPath(home: string): string {
  return join(home, 'remote-server.json');
}

export function knownHostsPath(home: string): string {
  return join(home, 'remote-known-hosts');
}

export function readServerSettings(home: string): StoredRelayServer | null {
  const path = serverSettingsPath(home);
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
    throw new RelayServerSettingsInvalid(path);
  }
  const settings = storedServerOf(parsed);
  if (settings === null) throw new RelayServerSettingsInvalid(path);
  return settings;
}

export function writeServerSettings(home: string, settings: StoredRelayServer): void {
  writePrivately(home, serverSettingsPath(home), `${JSON.stringify(settings, null, 2)}\n`);
  if (settings.hostKey === null) rmSync(knownHostsPath(home), { force: true });
  else {
    const { type, key } = settings.hostKey;
    writePrivately(home, knownHostsPath(home), `${settings.host.toLowerCase()} ${type} ${key}\n`);
  }
}

function writePrivately(home: string, path: string, text: string): void {
  mkdirSync(home, { recursive: true });
  const pending = join(home, `remote-server.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(pending, text, { flag: 'wx', mode: 0o600 });
  renameSync(pending, path);
}

function storedServerOf(value: unknown): StoredRelayServer | null {
  if (typeof value !== 'object' || value === null) return null;
  const fields = value as Readonly<Record<string, unknown>>;
  const { host, user, domain, keyPath } = fields;
  if (
    typeof host !== 'string' ||
    !isServerAddress(host) ||
    typeof user !== 'string' ||
    !isSshUser(user) ||
    typeof domain !== 'string' ||
    !isDomainName(domain) ||
    !(keyPath === null || typeof keyPath === 'string')
  ) {
    return null;
  }
  const hostKey = fields['hostKey'] === null ? null : hostKeyOf(fields['hostKey']);
  if (hostKey === undefined) return null;
  return { host, user, domain, keyPath, hostKey };
}

function hostKeyOf(value: unknown): StoredHostKey | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { type, fingerprint, key } = value as Readonly<Record<string, unknown>>;
  if (
    typeof type !== 'string' ||
    !/^[a-z0-9@.-]+$/.test(type) ||
    typeof fingerprint !== 'string' ||
    typeof key !== 'string' ||
    !/^[A-Za-z0-9+/=]+$/.test(key)
  ) {
    return undefined;
  }
  return { type, fingerprint, key };
}
