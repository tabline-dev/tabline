import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseOrExplain } from '../args.ts';
import { UsageError } from '../errors.ts';
import type { Io } from '../io.ts';
import { shellQuote } from '../shell-quote.ts';

export const statusLineUsage = 'tabline statusline [--install [--replace]]';

const bareCommand = 'tabline statusline';
const earlierTrackerCommand = /main\.[jt]s'? statusline$/;

type Settings = Record<string, unknown>;

interface StatusLineSetting {
  readonly type: 'command';
  readonly command: string;
}

function trackerStatusLine(): StatusLineSetting {
  const entry = realpathSync(
    fileURLToPath(new URL(`../main${extname(import.meta.url)}`, import.meta.url)),
  );
  return {
    type: 'command',
    command: `${shellQuote(process.execPath)} ${shellQuote(entry)} statusline`,
  };
}

export function statusLineSettingsPath(env: NodeJS.ProcessEnv): string {
  const configDir = env['CLAUDE_CONFIG_DIR'];
  const claudeDir =
    configDir === undefined || configDir === ''
      ? join(env['HOME'] ?? homedir(), '.claude')
      : configDir;
  return join(claudeDir, 'settings.json');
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

function commandOf(statusLine: unknown): string | null {
  if (typeof statusLine !== 'object' || statusLine === null || !('command' in statusLine)) {
    return null;
  }
  return typeof statusLine.command === 'string' ? statusLine.command : null;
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
  const path = statusLineSettingsPath(io.env);
  const settings = readSettings(path);
  const current = settings['statusLine'];
  const wanted = trackerStatusLine();
  const currentCommand = commandOf(current);
  if (currentCommand === wanted.command) {
    io.out(`The Tabline status line is already set in ${path}`);
    return 0;
  }
  const earlierOfOurs =
    currentCommand !== null &&
    (currentCommand === bareCommand || earlierTrackerCommand.test(currentCommand));
  if (current !== undefined && !earlierOfOurs && values.replace !== true) {
    throw new UsageError(
      `${path} already sets a status line (${currentCommand ?? JSON.stringify(current)}); pass --replace to replace it`,
    );
  }
  const addition = JSON.stringify({ statusLine: wanted }, null, 2);
  io.out(
    `Writing to ${path}:\n${addition}\n` +
      'The command names node and tabline by absolute paths, so it works where tabline is not on PATH. ' +
      'Run tabline statusline --install again after moving or upgrading Node.',
  );
  writeSettings(path, { ...settings, statusLine: wanted });
  return 0;
}

export function isStatusLineMissing(env: NodeJS.ProcessEnv): boolean {
  try {
    return readSettings(statusLineSettingsPath(env))['statusLine'] === undefined;
  } catch {
    return false;
  }
}

export function writeTrackerStatusLine(env: NodeJS.ProcessEnv): void {
  const path = statusLineSettingsPath(env);
  writeSettings(path, { ...readSettings(path), statusLine: trackerStatusLine() });
}

function writeSettings(path: string, settings: Settings): void {
  const target = existsSync(path) ? realpathSync(path) : path;
  const mode = existsSync(target) ? statSync(target).mode & 0o777 : 0o644;
  mkdirSync(dirname(target), { recursive: true });
  const temporary = `${target}.${randomBytes(6).toString('hex')}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(settings, null, 2)}\n`, { mode });
  chmodSync(temporary, mode);
  renameSync(temporary, target);
}
