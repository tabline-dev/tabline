import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';
import { createTmux, type Tmux } from '../src/tmux.ts';

export interface PrivateTmux {
  readonly tmux: Tmux;
  readonly env: NodeJS.ProcessEnv;
  readonly socket: string;
}

export function privateTmux(extraEnv: NodeJS.ProcessEnv = {}): PrivateTmux {
  const socket = `trk-test-${String(process.pid)}-${Math.random().toString(16).slice(2, 10)}`;
  const env = { ...process.env, TMUX: undefined, TRK_TMUX_SOCKET: socket, ...extraEnv };
  onTestFinished(() => {
    spawnSync('tmux', ['-L', socket, 'kill-server']);
    rmSync(join(tmpdir(), `tmux-${String(process.getuid?.() ?? 0)}`, socket), { force: true });
  });
  return { tmux: createTmux(env), env, socket };
}

export function fakeClaude(script: string, folderName = ''): string {
  const folder = mkdtempSync(join(tmpdir(), 'trk-fake-claude-'));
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
