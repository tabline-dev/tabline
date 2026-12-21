import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { findProjectRoot, projectRootOf } from '../src/project-root.ts';

function tempFolder(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-root-')));
  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

describe('projectRootOf', () => {
  it('takes the top of the git repository a folder sits in', () => {
    const repository = tempFolder();
    execFileSync('git', ['init', '-q', repository]);
    const nested = join(repository, 'packages', 'web');
    mkdirSync(nested, { recursive: true });
    expect(projectRootOf(nested)).toBe(repository);
  });

  it('keeps a folder outside any git repository as it is', () => {
    const folder = tempFolder();
    expect(projectRootOf(folder)).toBe(folder);
  });
});

describe('findProjectRoot', () => {
  it('finds the top of the git repository without blocking', async () => {
    const repository = tempFolder();
    execFileSync('git', ['init', '-q', repository]);
    const nested = join(repository, 'src');
    mkdirSync(nested);
    await expect(findProjectRoot(nested)).resolves.toBe(repository);
  });

  it('keeps a folder outside any git repository, or one that does not exist, as it is', async () => {
    const folder = tempFolder();
    await expect(findProjectRoot(folder)).resolves.toBe(folder);
    await expect(findProjectRoot(join(folder, 'gone'))).resolves.toBe(join(folder, 'gone'));
  });
});
