import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { releaseNotesOf } from '../packages/core/src/release-version.ts';
import { buildRelease } from './build-release.ts';

const root = mkdtempSync(join(tmpdir(), 'tabline-release-'));
const output = join(root, 'tabline');
const webBuild = join(root, 'web');

interface ReleaseManifest {
  readonly name: string;
  readonly version: string;
  readonly private?: boolean;
  readonly workspaces?: unknown;
  readonly devDependencies?: unknown;
  readonly scripts?: unknown;
  readonly bin: Readonly<Record<string, string>>;
  readonly dependencies: Readonly<Record<string, string>>;
}

function releaseManifest(): ReleaseManifest {
  return JSON.parse(readFileSync(join(output, 'package.json'), 'utf8')) as ReleaseManifest;
}

function runReleased(args: readonly string[], env: NodeJS.ProcessEnv = {}) {
  return spawnSync(
    process.execPath,
    [join(output, releaseManifest().bin['tabline'] ?? ''), ...args],
    {
      cwd: root,
      encoding: 'utf8',
      env: { PATH: process.env['PATH'], TABLINE_HOME: join(root, 'home'), ...env },
    },
  );
}

beforeAll(async () => {
  mkdirSync(webBuild, { recursive: true });
  writeFileSync(join(webBuild, 'index.html'), '<!doctype html><title>board</title>');
  await buildRelease({ output, webBuild });
  return () => {
    rmSync(root, { recursive: true, force: true });
  };
}, 60_000);

describe('the release build', () => {
  it('names the package @tabline-dev/tabline, publishes it for everyone and puts only the tabline command on the PATH', () => {
    const manifest = releaseManifest();
    expect(manifest).toMatchObject({
      name: '@tabline-dev/tabline',
      publishConfig: { access: 'public' },
    });
    expect(Object.keys(manifest.bin)).toEqual(['tabline']);
  });

  it('carries the notes of the release for the update window of older boards', () => {
    const root = JSON.parse(
      readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
    ) as unknown;
    expect(releaseNotesOf(releaseManifest())).toEqual(releaseNotesOf(root));
    const { added, fixed } = releaseNotesOf(root);
    expect([...added, ...fixed].length).toBeGreaterThan(0);
  });

  it('leaves out what only the repository needs', () => {
    const manifest = releaseManifest();
    expect(manifest.private).toBeUndefined();
    expect(manifest.workspaces).toBeUndefined();
    expect(manifest.devDependencies).toBeUndefined();
    expect(manifest.scripts).toBeUndefined();
  });

  it('depends on the outside packages of the code it carries and on no workspace', () => {
    expect(Object.keys(releaseManifest().dependencies).sort()).toEqual([
      'node-pty',
      'teleproto',
      'ws',
    ]);
  });

  it('carries a terminal module that its install script accepts without compiling', () => {
    const pty = join(output, 'node_modules/node-pty');
    expect(existsSync(join(pty, 'prebuilds/darwin-arm64/pty.node'))).toBe(true);
    expect(existsSync(join(pty, 'prebuilds/win32-x64/conpty.node'))).toBe(true);
    expect(existsSync(join(pty, 'prebuilds/win32-x64/conpty.pdb'))).toBe(false);
    const prebuilt = spawnSync(process.execPath, [join(pty, 'scripts/prebuild.js')], {
      env: { PATH: process.env['PATH'] },
    });
    expect(prebuilt.status).toBe(0);
  });

  it('has the install script compile the terminal module where the carried one does not load', () => {
    const moved = join(root, 'other-system');
    cpSync(join(output, 'node_modules/node-pty'), moved, { recursive: true });
    const prebuilt = join(moved, 'prebuilds', `${process.platform}-${process.arch}`, 'pty.node');
    writeFileSync(prebuilt, 'built for another system');
    expect(spawnSync(process.execPath, [join(moved, 'scripts/prebuild.js')]).status).toBe(1);
  });

  it('runs as plain JavaScript without type stripping', () => {
    const result = runReleased(['--version'], { NODE_OPTIONS: '--no-experimental-strip-types' });
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(`Tabline ${releaseManifest().version}\n`);
  });

  it('carries the board, the tour program and the relay deploy templates', () => {
    expect(existsSync(join(output, 'packages/web/dist/index.html'))).toBe(true);
    expect(existsSync(join(output, 'packages/server/src/tour-session.js'))).toBe(true);
    expect(existsSync(join(output, 'packages/server/src/relay-deploy/templates/install.sh'))).toBe(
      true,
    );
  });

  it('carries the relay as the TypeScript source a relay server runs', () => {
    const relayFiles = readdirSync(join(output, 'packages/relay/src'));
    expect(relayFiles).toContain('main.ts');
    expect(relayFiles.filter((file) => !file.endsWith('.ts'))).toEqual([]);
  });

  it('carries the Claude Code plugin and its marketplace', () => {
    expect(existsSync(join(output, 'plugin/hooks/hooks.json'))).toBe(true);
    expect(existsSync(join(output, '.claude-plugin/marketplace.json'))).toBe(true);
  });

  it('installs a status line that runs the released entry', () => {
    const home = join(root, 'user');
    const result = runReleased(['statusline', '--install'], { HOME: home });
    expect(result.status).toBe(0);
    const settings = JSON.parse(readFileSync(join(home, '.claude/settings.json'), 'utf8')) as {
      readonly statusLine: { readonly command: string };
    };
    expect(settings.statusLine.command).toMatch(/packages\/cli\/src\/main\.js'? statusline$/);
  });
});
