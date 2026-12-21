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
  connect: 'tabline remote connect <relay-url> [--secret-file <path>]',
  status: 'tabline remote status',
  disconnect: 'tabline remote disconnect',
} as const;

export const remoteUsage = Object.values(usage).join('\n');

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
  const { enrollBoard, relayOriginOf } = await import('@tracker/server/relay-enrollment');
  const relayUrl = relayOriginOf(typedUrl);
  const secretFile = values['secret-file'];
  const secret = (
    secretFile === undefined
      ? await io.readSecret('Enrollment secret: ')
      : readFileSync(secretFile, 'utf8')
  ).trim();
  if (secret === '') throw new UsageError('The enrollment secret is empty');
  const { config, host } = await enrollBoard(relayUrl, secret);
  writeRemoteConfig(trackerHome(io.env), config);
  io.out(
    `Connected this board to ${relayUrl} as ${host}. tabline board opens the tunnel while it runs`,
  );
  return 0;
}

function showRemoteStatus(io: Io): number {
  const home = trackerHome(io.env);
  const config = readRemoteConfig(home);
  if (config === null) {
    io.out('Remote access is not set up. Run tabline remote connect <relay-url>');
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
