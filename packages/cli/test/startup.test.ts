import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSandbox } from './sandbox.ts';

describe('starting tabline', () => {
  it('keeps the compiled code of its modules in a cache folder only the user can open', () => {
    const sandbox = createSandbox();
    const cacheHome = join(sandbox.root, 'cache');
    const temp = join(sandbox.root, 'temp');
    mkdirSync(temp);
    const result = sandbox.run(['card', 'list'], {
      env: { XDG_CACHE_HOME: cacheHome, TMPDIR: temp },
    });
    expect(result.status).toBe(0);
    const cache = join(cacheHome, 'tracker', 'node-compile-cache');
    expect(statSync(cache).mode & 0o777).toBe(0o700);
    expect(readdirSync(cache, { recursive: true }).length).toBeGreaterThan(0);
    expect(readdirSync(temp)).toEqual([]);
  });

  it('runs without the cache when its folder cannot be made', () => {
    const sandbox = createSandbox();
    const blocker = join(sandbox.root, 'blocker');
    writeFileSync(blocker, 'a file where the cache folder should be');
    const result = sandbox.run(['card', 'list'], { env: { XDG_CACHE_HOME: blocker } });
    expect(result).toMatchObject({ status: 0, stderr: '' });
  });

  it('runs without the cache and writes nothing in the current folder when HOME is empty', () => {
    const sandbox = createSandbox();
    const result = sandbox.run(['card', 'list'], { env: { HOME: '' } });
    expect(result).toMatchObject({ status: 0, stderr: '' });
    expect(existsSync(join(sandbox.project, '.cache'))).toBe(false);
  });
});
