import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runUpdateCommand } from '../src/commands/update.ts';
import type { Io } from '../src/io.ts';

const registries: Server[] = [];

afterEach(async () => {
  await Promise.all(
    registries.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => {
            resolve();
          });
        }),
    ),
  );
});

async function registryWithLatest(version: string | null): Promise<string> {
  const server = createServer((_request, response) => {
    response.writeHead(version === null ? 404 : 200, { 'content-type': 'application/json' });
    response.end(version === null ? '"Not Found"' : JSON.stringify({ version }));
  });
  registries.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

interface Machine {
  readonly root: string;
  readonly calls: string;
  readonly bin: string;
}

function machine(installed: string, failing: readonly string[] = []): Machine {
  const folder = mkdtempSync(join(tmpdir(), 'tabline-update-'));
  const root = join(folder, 'tabline');
  const bin = join(folder, 'bin');
  const calls = join(folder, 'calls.log');
  mkdirSync(root);
  mkdirSync(bin);
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'tabline', version: installed }),
  );
  writeFileSync(calls, '');
  for (const program of ['npm', 'claude']) {
    const fails = failing.includes(program);
    writeFileSync(
      join(bin, program),
      `#!/bin/sh\necho "${program} $*" >> "${calls}"\n${fails ? `echo "${program} broke" >&2\nexit 3\n` : ''}`,
    );
    chmodSync(join(bin, program), 0o755);
  }
  return { root, calls, bin };
}

interface Run {
  readonly code: number;
  readonly out: string[];
  readonly err: string[];
}

async function update(target: Machine, registry: string): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = {
    argv: ['update'],
    env: { PATH: `${target.bin}:/usr/bin:/bin`, TABLINE_NPM_REGISTRY: registry },
    cwd: target.root,
    readStdin: () => Promise.resolve(''),
    interactive: false,
    ask: () => Promise.resolve(''),
    readSecret: () => Promise.resolve(''),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    untilStopped: () => Promise.resolve(),
  };
  const code = await runUpdateCommand([], io, target.root);
  return { code, out, err };
}

function callsOf(target: Machine): string[] {
  return readFileSync(target.calls, 'utf8').split('\n').filter(Boolean);
}

describe('tabline update', () => {
  it('installs the newer release from npm and updates the Claude Code plugin', async () => {
    const target = machine('0.1.0');
    const run = await update(target, await registryWithLatest('0.2.0'));
    expect(run.code).toBe(0);
    expect(callsOf(target)).toEqual([
      'npm install -g @tabline-dev/tabline@0.2.0',
      'claude plugin marketplace update tabline',
      'claude plugin update tabline@tabline',
    ]);
    expect(run.out.join('\n')).toMatch(/Updated Tabline 0\.1\.0 to 0\.2\.0/);
    expect(run.out.join('\n')).toMatch(/restart tabline board/i);
  });

  it('changes nothing when the installed release is the latest', async () => {
    const target = machine('0.2.0');
    const run = await update(target, await registryWithLatest('0.2.0'));
    expect(run.code).toBe(0);
    expect(callsOf(target)).toEqual([]);
    expect(run.out).toEqual(['Tabline 0.2.0 is up to date']);
  });

  it('says so when npm cannot be asked for the latest release', async () => {
    const target = machine('0.1.0');
    const run = await update(target, await registryWithLatest(null));
    expect(run.code).toBe(1);
    expect(callsOf(target)).toEqual([]);
    expect(run.err).toEqual(['tabline: Could not get the latest Tabline release from npm']);
  });

  it('stops before the plugin when npm fails to install the release', async () => {
    const target = machine('0.1.0', ['npm']);
    const run = await update(target, await registryWithLatest('0.2.0'));
    expect(run.code).toBe(1);
    expect(callsOf(target)).toEqual(['npm install -g @tabline-dev/tabline@0.2.0']);
    expect(run.err).toEqual([
      'tabline: npm install -g @tabline-dev/tabline@0.2.0 failed: npm broke',
    ]);
  });

  it('reports the plugin command to run by hand when the plugin update fails', async () => {
    const target = machine('0.1.0', ['claude']);
    const run = await update(target, await registryWithLatest('0.2.0'));
    expect(run.code).toBe(1);
    expect(run.out.join('\n')).toMatch(/Updated Tabline 0\.1\.0 to 0\.2\.0/);
    expect(run.err).toEqual([
      'tabline: The plugin was not updated (claude broke); run: claude plugin marketplace update tabline && claude plugin update tabline@tabline',
    ]);
  });

  it('leaves a git checkout to git', async () => {
    const target = machine('0.1.0');
    mkdirSync(join(target.root, '.git'));
    const run = await update(target, await registryWithLatest('0.2.0'));
    expect(run.code).toBe(1);
    expect(callsOf(target)).toEqual([]);
    expect(run.err).toEqual([
      'tabline: This Tabline runs from a git checkout; update it with git pull, npm install and npm run build',
    ]);
  });
});
