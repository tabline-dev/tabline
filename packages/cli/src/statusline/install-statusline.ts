import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { parseOrExplain } from '../args.ts';
import { UsageError } from '../errors.ts';
import type { Io } from '../io.ts';

export const statusLineUsage = 'trk statusline [--install [--replace]]';

const trackerStatusLine = { type: 'command', command: 'trk statusline' } as const;

type Settings = Record<string, unknown>;

function settingsPathOf(env: NodeJS.ProcessEnv): string {
  return join(env['HOME'] ?? homedir(), '.claude', 'settings.json');
}

function readSettings(path: string): Settings {
  if (!existsSync(path)) return {};
  let settings: unknown;
  try {
    settings = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new UsageError(`Cannot read ${path}, so it was left alone`, { cause: error });
  }
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    throw new UsageError(`${path} does not hold a JSON object, so it was left alone`);
  }
  return settings as Settings;
}

function isTrackerStatusLine(statusLine: unknown): boolean {
  return JSON.stringify(statusLine) === JSON.stringify(trackerStatusLine);
}

function describeStatusLine(statusLine: unknown): string {
  if (typeof statusLine === 'object' && statusLine !== null && 'command' in statusLine) {
    return String(statusLine.command);
  }
  return JSON.stringify(statusLine);
}

export function installStatusLine(args: readonly string[], io: Io): number {
  const { values } = parseOrExplain(
    () =>
      parseArgs({
        args: [...args],
        options: { install: { type: 'boolean' }, replace: { type: 'boolean' } },
        strict: true,
      }),
    statusLineUsage,
  );
  if (values.install !== true) throw new UsageError(`Usage: ${statusLineUsage}`);
  const path = settingsPathOf(io.env);
  const settings = readSettings(path);
  const current = settings['statusLine'];
  if (isTrackerStatusLine(current)) {
    io.out(`The tracker status line is already set in ${path}`);
    return 0;
  }
  if (current !== undefined && values.replace !== true) {
    throw new UsageError(
      `${path} already sets a status line (${describeStatusLine(current)}); pass --replace to replace it`,
    );
  }
  const addition = JSON.stringify({ statusLine: trackerStatusLine }, null, 2);
  io.out(`Writing to ${path}:\n${addition}`);
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(
    temporary,
    `${JSON.stringify({ ...settings, statusLine: trackerStatusLine }, null, 2)}\n`,
  );
  renameSync(temporary, path);
  return 0;
}
