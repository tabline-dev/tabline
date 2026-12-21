import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filesChangedUnder } from '../src/hooks/changed-files.ts';

function writeFile(path: string): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, 'x');
  return path;
}

function scanBudget() {
  return { deadlineMs: Date.now() + 10_000, maxEntries: 10_000 };
}

describe('files changed under a folder that holds several repositories', () => {
  it('finds files outside the repositories and none inside them', () => {
    const root = mkdtempSync(join(tmpdir(), 'tabline-scan-'));
    const home = mkdtempSync(join(tmpdir(), 'tabline-home-'));
    mkdirSync(join(root, 'one', '.git'), { recursive: true });
    mkdirSync(join(root, 'two', '.git'), { recursive: true });
    const sinceMs = Date.now() - 1000;
    writeFile(join(root, 'one', 'inside.md'));
    writeFile(join(root, 'two', 'deep', 'inside.md'));
    const outside = writeFile(join(root, 'plain', 'out.docx'));
    const found = filesChangedUnder(root, home, sinceMs, scanBudget());
    expect(found.map((file) => file.path)).toEqual([outside]);
  });
});
