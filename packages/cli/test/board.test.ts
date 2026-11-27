import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSandbox } from './sandbox.ts';

const mainPath = fileURLToPath(new URL('../src/main.ts', import.meta.url));

describe('trk board', () => {
  it('serves the board API until it is stopped', async () => {
    const sandbox = createSandbox();
    const child = spawn(process.execPath, [mainPath, 'board', '--port', '0'], {
      env: { PATH: process.env['PATH'], TRK_HOME: sandbox.home },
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
        reject(new Error(`trk board exited early: ${output}`));
      });
    });
    const token = readFileSync(join(sandbox.home, 'token'), 'utf8').trim();
    const url = new URL(loginUrl).origin;
    expect(loginUrl).toBe(`${url}/#token=${token}`);
    const response = await fetch(`${url}/api/projects`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    const exited = new Promise<number | null>((resolve) => {
      child.once('exit', resolve);
    });
    child.kill('SIGTERM');
    expect(await exited).toBe(0);
  });

  it('refuses a port that is not a number', () => {
    const result = createSandbox().run(['board', '--port', 'abc']);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Usage: trk board');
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
      `Port ${String(port)} is already in use. Is another trk board running? Pick another with --port <n>\n`,
    );
  });
});
