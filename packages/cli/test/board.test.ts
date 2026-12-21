import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createSandbox } from './sandbox.ts';

const mainPath = fileURLToPath(new URL('../src/main.ts', import.meta.url));

interface RunningBoard {
  readonly url: string;
  readonly token: string;
  readonly stop: () => Promise<number | null>;
}

async function startBoard(extraArgs: readonly string[] = []): Promise<RunningBoard> {
  const sandbox = createSandbox();
  const child = spawn(process.execPath, [mainPath, 'board', '--port', '0', ...extraArgs], {
    env: { PATH: process.env['PATH'], TABLINE_HOME: sandbox.home },
  });
  const loginUrl = await new Promise<string>((resolve, reject) => {
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      output += chunk;
      const match = /Board: (http:\/\/127\.0\.0\.1:\d+\/#token=[0-9a-f]{64})/.exec(output);
      if (match?.[1] !== undefined) resolve(match[1]);
    });
    child.once('exit', () => {
      reject(new Error(`tabline board exited early: ${output}`));
    });
  });
  const token = readFileSync(join(sandbox.home, 'token'), 'utf8').trim();
  const url = new URL(loginUrl).origin;
  expect(loginUrl).toBe(`${url}/#token=${token}`);
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', resolve);
  });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  return {
    url,
    token,
    stop: () => {
      child.kill('SIGTERM');
      return exited;
    },
  };
}

describe('tabline board', () => {
  it('serves the board API until it is stopped', async () => {
    const board = await startBoard();
    const response = await fetch(`${board.url}/api/projects`, {
      headers: { authorization: `Bearer ${board.token}` },
    });
    expect(response.status).toBe(200);
    expect(await board.stop()).toBe(0);
  });

  it('accepts a request from an origin given with --allow-origin and refuses another', async () => {
    const board = await startBoard(['--allow-origin', 'http://localhost:5173']);
    const asOrigin = (origin: string) =>
      fetch(`${board.url}/api/projects`, {
        headers: { authorization: `Bearer ${board.token}`, origin },
      });
    expect((await asOrigin('http://localhost:5173')).status).toBe(200);
    expect((await asOrigin('http://localhost:5174')).status).toBe(403);
    await board.stop();
  });

  it('exits cleanly on a stop signal that arrives while the server is still starting', async () => {
    const sandbox = createSandbox();
    const child = spawn(process.execPath, [mainPath, 'board', '--port', '0'], {
      env: { PATH: process.env['PATH'], TABLINE_HOME: sandbox.home },
    });
    onTestFinished(() => {
      child.kill('SIGKILL');
    });
    const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
      (resolve) => {
        child.once('exit', (code, signal) => {
          resolve({ code, signal });
        });
      },
    );
    const deadline = Date.now() + 10_000;
    while (!existsSync(join(sandbox.home, 'token'))) {
      if (Date.now() > deadline) throw new Error('tabline board never created its token');
      await new Promise((resolve) => {
        setTimeout(resolve, 5);
      });
    }
    child.kill('SIGTERM');
    expect(await exited).toEqual({ code: 0, signal: null });
  });

  it('refuses a port that is not a number', () => {
    const result = createSandbox().run(['board', '--port', 'abc']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Usage: tabline board');
  });

  it('explains a port that is already taken instead of crashing', async () => {
    const blocker = createServer();
    const port = await new Promise<number>((resolve) => {
      blocker.listen(0, '127.0.0.1', () => {
        const address = blocker.address();
        resolve(typeof address === 'object' && address !== null ? address.port : 0);
      });
    });
    const result = createSandbox().run(['board', '--port', String(port)]);
    blocker.close();
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(
      `tabline: Port ${String(port)} is already in use. Is another tabline board running? Pick another with --port <n>\n`,
    );
  });
});
