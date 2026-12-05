import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  boardIsRunning,
  forgetRemoteConfig,
  readRemoteConfig,
  trackerHome,
  writeRemoteConfig,
} from '@tracker/core';
import { parseOrExplain } from '../args.ts';
import { UsageError } from '../errors.ts';
import type { Io } from '../io.ts';

const usage = {
  connect: 'trk remote connect <relay-url> [--secret-file <path>]',
  status: 'trk remote status',
  disconnect: 'trk remote disconnect',
} as const;

export const remoteUsage = Object.values(usage).join('\n');

const loopbackHosts: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);

export async function runRemoteCommand(args: readonly string[], io: Io): Promise<number> {
  const [subcommand, ...rest] = args;
  if (subcommand === 'connect') return connectToRelay(rest, io);
  if (subcommand === 'status' && rest.length === 0) return showRemoteStatus(io);
  if (subcommand === 'disconnect' && rest.length === 0) return forgetRelay(io);
  throw new UsageError(`Usage:\n${remoteUsage}`);
}

async function connectToRelay(args: readonly string[], io: Io): Promise<number> {
  const { values, positionals } = parseOrExplain(
    () =>
      parseArgs({
        args: [...args],
        allowPositionals: true,
        options: { 'secret-file': { type: 'string' } },
      }),
    usage.connect,
  );
  const [typedUrl, ...extra] = positionals;
  if (typedUrl === undefined || extra.length > 0) {
    throw new UsageError(`Name the relay URL\nUsage: ${usage.connect}`);
  }
  const relayUrl = relayOriginOf(typedUrl);
  const secretFile = values['secret-file'];
  const secret = (
    secretFile === undefined
      ? await io.readSecret('Enrollment secret: ')
      : readFileSync(secretFile, 'utf8')
  ).trim();
  if (secret === '') throw new UsageError('The enrollment secret is empty');
  const { enrollBoard } = await import('@tracker/server/relay-enrollment');
  const { config, host } = await enrollBoard(relayUrl, secret);
  writeRemoteConfig(trackerHome(io.env), config);
  io.out(
    `Connected this board to ${relayUrl} as ${host}. trk board opens the tunnel while it runs`,
  );
  return 0;
}

function relayOriginOf(typed: string): string {
  let url: URL;
  try {
    url = new URL(typed);
  } catch {
    throw new UsageError(`Expected a relay URL such as https://tracker.example, got ${typed}`);
  }
  const local = url.protocol === 'http:' && loopbackHosts.has(url.hostname);
  if (url.protocol !== 'https:' && !local) {
    throw new UsageError(`The relay URL must start with https://, got ${typed}`);
  }
  return url.origin;
}

function showRemoteStatus(io: Io): number {
  const home = trackerHome(io.env);
  const config = readRemoteConfig(home);
  if (config === null) {
    io.out('Remote access is not set up. Run trk remote connect <relay-url>');
    return 0;
  }
  const board = boardIsRunning(home)
    ? 'running; the Remote tab of the board shows the tunnel'
    : 'not running, so no tunnel is open';
  io.out(
    [
      `Relay: ${config.relayUrl}`,
      `Remote access: ${config.enabled ? 'on' : 'off'}`,
      `Board: ${board}`,
    ].join('\n'),
  );
  return 0;
}

function forgetRelay(io: Io): number {
  const home = trackerHome(io.env);
  const config = readRemoteConfig(home);
  if (config === null || !forgetRemoteConfig(home)) {
    io.out('Remote access was not set up');
    return 0;
  }
  io.out(`Forgot the relay ${config.relayUrl}; a running board closes its tunnel`);
  return 0;
}
