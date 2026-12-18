import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createSandbox, type Sandbox } from './sandbox.ts';

const mainPath = fileURLToPath(new URL('../src/main.ts', import.meta.url));

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => {
    server.close(resolve);
  });
  return port;
}

function machineWithScreen(sandbox: Sandbox) {
  const bin = join(sandbox.root, 'bin');
  const opened = join(sandbox.root, 'opened');
  mkdirSync(bin);
  writeFileSync(join(bin, 'xdg-open'), '#!/bin/sh\nprintf %s "$1" > "$OPENED"\n');
  chmodSync(join(bin, 'xdg-open'), 0o755);
  return {
    opened,
    env: { PATH: bin, HOME: sandbox.root, TRK_HOME: sandbox.home, DISPLAY: ':1', OPENED: opened },
  };
}

function startTabline(port: number, env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, [mainPath, 'start', '--port', String(port)], { env });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
    });
  }
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', resolve);
  });
  return { exited, output: () => output, stop: () => child.kill('SIGTERM') };
}

describe.runIf(process.platform === 'linux')('trk start', () => {
  it('opens the board in the browser by a link without the token, again when it already runs', async () => {
    const sandbox = createSandbox();
    const { env, opened } = machineWithScreen(sandbox);
    const port = await freePort();
    const board = startTabline(port, env);
    await expect.poll(board.output, { timeout: 10_000 }).toContain('Opened in your browser');
    const token = readFileSync(join(sandbox.home, 'token'), 'utf8').trim();
    const firstLink = readFileSync(opened, 'utf8');
    expect(firstLink).toContain(`http://127.0.0.1:${String(port)}/api/sign-in-links/`);
    expect(firstLink).not.toContain(token);
    const page = await fetch(firstLink, { redirect: 'manual' });
    expect(page.headers.get('location')).toBe(`/#token=${token}`);

    const again = startTabline(port, env);
    expect(await again.exited).toBe(0);
    expect(again.output()).toContain('already running');
    expect(readFileSync(opened, 'utf8')).not.toBe(firstLink);
    board.stop();
    expect(await board.exited).toBe(0);
  }, 30_000);

  it('opens the running board on the port it listens on, not on the port asked for', async () => {
    const sandbox = createSandbox();
    const { env } = machineWithScreen(sandbox);
    const port = await freePort();
    const board = startTabline(port, env);
    await expect.poll(board.output, { timeout: 10_000 }).toContain('Opened in your browser');

    const again = startTabline(await freePort(), env);
    expect(await again.exited).toBe(0);
    expect(again.output()).toContain(`already running: http://127.0.0.1:${String(port)}/`);
    board.stop();
    expect(await board.exited).toBe(0);
  }, 30_000);

  it('refuses to start a second board on the same home while the running one does not answer', async () => {
    const sandbox = createSandbox();
    const { env } = machineWithScreen(sandbox);
    const silentPort = await freePort();
    mkdirSync(sandbox.home, { recursive: true });
    writeFileSync(join(sandbox.home, 'board-heartbeat'), `4242\n${String(silentPort)}\n`);
    const port = await freePort();

    const second = startTabline(port, env);
    expect(await second.exited).toBe(1);
    expect(second.output()).toContain(
      `A board already runs on this machine at http://127.0.0.1:${String(silentPort)}`,
    );
    await expect(fetch(`http://127.0.0.1:${String(port)}/`)).rejects.toThrow();
  }, 30_000);
});

describe('the program without arguments', () => {
  async function firstOutputOf(name: string): Promise<string> {
    const sandbox = createSandbox();
    const link = join(sandbox.root, name);
    symlinkSync(mainPath, link);
    const child = spawn(process.execPath, [link], {
      env: { PATH: '/nonexistent', HOME: sandbox.root, TRK_HOME: sandbox.home },
    });
    onTestFinished(() => {
      child.kill('SIGKILL');
    });
    return await new Promise((resolve) => {
      child.stdout.setEncoding('utf8').once('data', resolve);
    });
  }

  it('prints the help when called trk, which sessions do', async () => {
    expect(await firstOutputOf('trk')).toContain('Usage:');
  });

  it('starts setting up when called tabline', async () => {
    expect(await firstOutputOf('tabline')).toContain('Claude Code is missing');
  });
});
