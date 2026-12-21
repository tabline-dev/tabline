import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { onTestFinished } from 'vitest';

const mainPath = fileURLToPath(new URL('../src/main.ts', import.meta.url));

export interface TablineResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface RunOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly stdin?: string;
  readonly cwd?: string;
}

export interface RunningTabline {
  readonly finished: Promise<TablineResult>;
  readonly send: (signal: NodeJS.Signals) => void;
}

export interface Sandbox {
  readonly root: string;
  readonly home: string;
  readonly project: string;
  readonly run: (args: readonly string[], options?: RunOptions) => TablineResult;
  readonly start: (args: readonly string[], options?: RunOptions) => RunningTabline;
}

export function createGitRepo(path: string): string {
  mkdirSync(path, { recursive: true });
  execFileSync('git', ['init', '-q', path]);
  return realpathSync(path);
}

export function createSandbox(): Sandbox {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-cli-')));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const home = join(root, 'home');
  const project = createGitRepo(join(root, 'project'));
  return {
    root,
    home,
    project,
    run: (args, options = {}) => {
      const result = spawnSync(process.execPath, [mainPath, ...args], {
        cwd: options.cwd ?? project,
        input: options.stdin ?? '',
        encoding: 'utf8',
        env: { PATH: process.env['PATH'], TABLINE_HOME: home, ...options.env },
      });
      return { status: result.status, stdout: result.stdout, stderr: result.stderr };
    },
    start: (args, options = {}) => {
      const child = spawn(process.execPath, [mainPath, ...args], {
        cwd: options.cwd ?? project,
        env: { PATH: process.env['PATH'], TABLINE_HOME: home, ...options.env },
      });
      onTestFinished(() => {
        child.kill('SIGKILL');
      });
      const finished = new Promise<TablineResult>((resolve, reject) => {
        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
          stdout += chunk;
        });
        child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
          stderr += chunk;
        });
        child.on('error', reject);
        child.on('close', (status) => {
          resolve({ status, stdout, stderr });
        });
      });
      child.stdin.end(options.stdin ?? '');
      return {
        finished,
        send: (signal) => {
          child.kill(signal);
        },
      };
    },
  };
}
