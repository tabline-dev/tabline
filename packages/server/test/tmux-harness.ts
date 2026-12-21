import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';
import { createTmux, type Tmux } from '../src/tmux.ts';
import { tempFolder } from './temp-folder.ts';

export interface PrivateTmux {
  readonly tmux: Tmux;
  readonly env: NodeJS.ProcessEnv;
  readonly socket: string;
}

export function privateTmux(extraEnv: NodeJS.ProcessEnv = {}): PrivateTmux {
  const socket = `tabline-test-${String(process.pid)}-${Math.random().toString(16).slice(2, 10)}`;
  const env = { ...process.env, TMUX: undefined, TABLINE_TMUX_SOCKET: socket, ...extraEnv };
  onTestFinished(() => {
    spawnSync('tmux', ['-L', socket, 'kill-server']);
    rmSync(join(tmpdir(), `tmux-${String(process.getuid?.() ?? 0)}`, socket), { force: true });
  });
  return { tmux: createTmux(env), env, socket };
}

export function stopTmuxServer(tmux: Tmux, socket: string): void {
  const pid = Number(tmux.run(['display-message', '-p', '#{pid}']).trim());
  tmux.run(['kill-server']);
  const deadline = Date.now() + 3000;
  while (processIsAlive(pid) || socketAnswers(socket)) {
    if (Date.now() > deadline) throw new Error(`tmux server ${String(pid)} did not stop`);
    spawnSync('sleep', ['0.02']);
  }
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function socketAnswers(socket: string): boolean {
  return spawnSync('tmux', ['-L', socket, 'list-sessions']).status === 0;
}

export function fakeClaude(script: string, folderName = ''): string {
  const folder = tempFolder('tabline-fake-claude-');
  const directory = folderName === '' ? folder : join(folder, folderName);
  mkdirSync(directory, { recursive: true });
  const path = join(directory, 'claude');
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, 0o755);
  return path;
}

export function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (check()) resolve();
      else if (Date.now() > deadline) reject(new Error('Timed out waiting'));
      else setTimeout(poll, 25);
    };
    poll();
  });
}

const paneDeathWaitMs = 10_000;

function paneAndServerPidsOf(text: string): [number, number] {
  const pids = text.trim().split(' ').map(Number);
  const [panePid, serverPid] = pids;
  if (pids.length !== 2 || panePid === undefined || serverPid === undefined) {
    throw new Error(`tmux gave no pane and server process ids: ${text}`);
  }
  if (!pids.every((pid) => Number.isInteger(pid) && pid > 1)) {
    throw new Error(`tmux gave no pane and server process ids: ${text}`);
  }
  return [panePid, serverPid];
}

export async function startDeadSession(
  tmux: Tmux,
  sessionName: string,
  options: { readonly recordedExit?: boolean } = {},
): Promise<void> {
  const target = `=${sessionName}:`;
  tmux.run(['new-session', '-d', '-s', sessionName, '--', 'sleep', '600']);
  tmux.run(['set-option', '-w', '-t', target, 'remain-on-exit', 'on']);
  const [panePid, serverPid] = paneAndServerPidsOf(
    tmux.run(['display-message', '-p', '-t', target, '#{pane_pid} #{pid}']),
  );
  process.kill(panePid);
  await waitFor(() => {
    const [dead, deadTime = ''] = tmux
      .run(['display-message', '-p', '-t', target, '#{pane_dead} #{pane_dead_time}'])
      .trim()
      .split(' ');
    if (dead !== '1') return false;
    if (options.recordedExit === false || /^[0-9]+$/.test(deadTime)) return true;
    process.kill(serverPid, 'SIGCHLD');
    return false;
  }, paneDeathWaitMs);
}

export interface RecordingProgram {
  readonly program: string;
  readonly received: () => string;
  readonly ready: () => boolean;
  readonly pid: () => number;
}

export function recordingProgram(
  options: { readonly keepsShell?: boolean; readonly quitsAfterFirstKey?: boolean } = {},
): RecordingProgram {
  const folder = tempFolder('tabline-recording-');
  const log = join(folder, 'received');
  const readyFile = join(folder, 'ready');
  const pidFile = join(folder, 'pid');
  const reader = options.quitsAfterFirstKey === true ? 'head -c 1' : 'cat';
  const record = options.keepsShell === true ? reader : `exec ${reader}`;
  const program = fakeClaude(
    `echo $$ > '${pidFile}'; printf '\\033[?2004h'; stty raw -echo; touch '${readyFile}'; ${record} > '${log}'`,
  );
  return {
    program,
    received: () => (existsSync(log) ? readFileSync(log, 'utf8') : ''),
    ready: () => existsSync(readyFile),
    pid: () => Number(readFileSync(pidFile, 'utf8').trim()),
  };
}
