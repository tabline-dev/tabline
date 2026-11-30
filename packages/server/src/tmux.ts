import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';

export interface Tmux {
  readonly run: (args: readonly string[]) => string;
  readonly baseArgs: readonly string[];
  readonly socketPath: string;
}

export class ProgramExitedAtOnce extends Error {}

export class FolderMissing extends Error {}

export interface Launch {
  readonly cwd: string;
  readonly cardId: number | null;
  readonly resume: string | null;
  readonly claudeArgs: readonly string[];
}

const targetPattern = /^(%[0-9]+|trk-[0-9a-f]{8})$/;

export function isTmuxTarget(value: string): boolean {
  return targetPattern.test(value);
}

export function attachArgs(tmux: Tmux, target: string): string[] {
  return [...tmux.baseArgs, 'attach-session', '-t', exactTarget(target)].map(tmuxArgument);
}

export function switchArgs(tmux: Tmux, target: string): string[] {
  return [...tmux.baseArgs, 'switch-client', '-t', exactTarget(target)].map(tmuxArgument);
}

export function exactTarget(target: string): string {
  return target.startsWith('trk-') ? `=${target}` : target;
}

export function tmuxAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return spawnSync('tmux', ['-V'], { env }).status === 0;
}

export function createTmux(env: NodeJS.ProcessEnv): Tmux {
  const name = env['TRK_TMUX_SOCKET'];
  const named = name !== undefined && name !== '';
  return tmuxWith(
    env,
    named ? ['-L', name] : [],
    join(
      env['TMUX_TMPDIR'] || '/tmp',
      `tmux-${String(process.getuid?.() ?? 0)}`,
      named ? name : 'default',
    ),
  );
}

export function tmuxAt(env: NodeJS.ProcessEnv, socketPath: string): Tmux {
  return tmuxWith(env, ['-S', socketPath], socketPath);
}

function tmuxWith(env: NodeJS.ProcessEnv, baseArgs: readonly string[], socketPath: string): Tmux {
  return {
    baseArgs,
    socketPath,
    run: (args) =>
      execFileSync('tmux', [...baseArgs, ...args].map(tmuxArgument), {
        encoding: 'utf8',
        env: withoutTmux(env),
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5000,
      }),
  };
}

export function tmuxArgument(argument: string): string {
  if (argument.endsWith('\\;')) {
    throw new TypeError(`tmux cannot pass an argument ending in a backslash and ";": ${argument}`);
  }
  return argument.endsWith(';') ? `${argument.slice(0, -1)}\\;` : argument;
}

export function withoutTmux(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([key]) => key !== 'TMUX' && key !== 'TMUX_PANE'),
  );
}

export function launchSession(tmux: Tmux, launch: Launch, env: NodeJS.ProcessEnv): string {
  if (!isDirectory(launch.cwd)) throw new FolderMissing(`Folder ${launch.cwd} does not exist`);
  const name = `trk-${randomBytes(4).toString('hex')}`;
  const claude = env['TRK_CLAUDE'] ?? 'claude';
  const cardEnv = launch.cardId === null ? [] : ['-e', `TRK_CARD_ID=${String(launch.cardId)}`];
  const resume = launch.resume === null ? [] : ['--resume', launch.resume];
  tmux.run([
    'new-session',
    '-d',
    '-s',
    name,
    '-c',
    launch.cwd.replaceAll('#', '##'),
    ...cardEnv,
    '--',
    'env',
    '--',
    claude,
    ...resume,
    ...launch.claudeArgs,
  ]);
  try {
    tmux.run(['set-option', '-t', `${exactTarget(name)}:`, 'window-size', 'latest']);
  } catch (error) {
    if (liveTargets(tmux)?.targets.has(name) === true) throw error;
    throw new ProgramExitedAtOnce(`${claude} exited as soon as it started`, { cause: error });
  }
  return name;
}

export interface LiveTargets {
  readonly pid: number;
  readonly targets: ReadonlySet<string>;
}

const noServerPid = 0;

export function liveTargets(tmux: Tmux): LiveTargets | null {
  let listing: string;
  try {
    listing = tmux.run([
      'list-panes',
      '-a',
      '-F',
      '#{pid}\t#{pane_dead}\t#{pane_id}\t#{session_name}',
    ]);
  } catch (error) {
    return isNoServer(error) ? { pid: noServerPid, targets: new Set() } : null;
  }
  let pid = noServerPid;
  const targets = new Set<string>();
  for (const line of listing.split('\n')) {
    const [linePid, dead, paneId, ...nameParts] = line.split('\t');
    if (linePid === undefined || paneId === undefined || !/^[0-9]+$/.test(linePid)) continue;
    pid = Number(linePid);
    if (dead === '1') continue;
    for (const target of [paneId, nameParts.join('\t')]) {
      if (isTmuxTarget(target)) targets.add(target);
    }
  }
  return { pid, targets };
}

function isNoServer(error: unknown): boolean {
  if (!(error instanceof Error) || !('stderr' in error)) return false;
  const stderr = String(error.stderr);
  return /no server running|error connecting to .* \(No such file or directory\)/.test(stderr);
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
