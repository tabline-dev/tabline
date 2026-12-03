import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { projectRootOf } from '../src/project-root.ts';

function tempFolder(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'trk-root-')));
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
