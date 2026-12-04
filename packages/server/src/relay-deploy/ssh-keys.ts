import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { SshKeyChoice, SshKeyList } from '@tracker/core/types';

const notKeys = /^(known_hosts|authorized_keys|config|environment|agent)|\.(pub|old|bak)$/;
const privateKeyHeader = /^-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;

export function listSshKeys(userHome: string, env: NodeJS.ProcessEnv): SshKeyList {
  const agentSocket = env['SSH_AUTH_SOCK'];
  return {
    keys: sshKeysIn(userHome),
    agent: agentSocket !== undefined && agentSocket !== '',
  };
}

export function sshKeysIn(userHome: string): SshKeyChoice[] {
  const folder = join(userHome, '.ssh');
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return [];
  }
  return names
    .filter((name) => !notKeys.test(name))
    .map((name) => ({ name, path: join(folder, name) }))
    .filter(({ path }) => isPrivateKey(path))
    .sort((left, right) => left.name.localeCompare(right.name));
}

function isPrivateKey(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
  } catch {
    return false;
  }
  return existsSync(`${path}.pub`) || privateKeyHeader.test(firstBytesOf(path));
}

function firstBytesOf(path: string): string {
  const buffer = Buffer.alloc(64);
  let descriptor: number | null = null;
  try {
    descriptor = openSync(path, 'r');
    const read = readSync(descriptor, buffer, 0, buffer.length, 0);
    return buffer.subarray(0, read).toString('latin1');
  } catch {
    return '';
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}
