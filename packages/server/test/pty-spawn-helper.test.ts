import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeExecutable, spawnHelperPathOf } from '../src/pty-spawn-helper.ts';

describe('the node-pty spawn helper', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('lives in the prebuild folder of the platform and arch on macOS', () => {
    expect(spawnHelperPathOf('/pty', 'darwin', 'arm64')).toBe(
      '/pty/prebuilds/darwin-arm64/spawn-helper',
    );
  });

  it('is not needed on Linux or Windows', () => {
    expect(spawnHelperPathOf('/pty', 'linux', 'x64')).toBeNull();
    expect(spawnHelperPathOf('/pty', 'win32', 'x64')).toBeNull();
  });

  it('becomes executable when npm skipped the node-pty install script that sets the bit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pty-helper-'));
    dirs.push(dir);
    const helper = join(dir, 'spawn-helper');
    writeFileSync(helper, '', { mode: 0o644 });
    makeExecutable(helper);
    expect(statSync(helper).mode & 0o777).toBe(0o755);
  });

  it('leaves a missing helper alone', () => {
    expect(() => {
      makeExecutable('/nonexistent/spawn-helper');
    }).not.toThrow();
  });
});
