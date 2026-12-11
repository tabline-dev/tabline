import { execFileSync } from 'node:child_process';
import { type Dirent, readdirSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';

export interface ChangedFile {
  readonly path: string;
  readonly changedAtMs: number;
}

export interface ScanBudget {
  readonly deadlineMs: number;
  readonly maxEntries: number;
}

const skippedFolders: ReadonlySet<string> = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  'coverage',
]);

const gitOutputLimit = 16 * 1024 * 1024;

export function changedFileAt(path: string, sinceMs: number): ChangedFile | null {
  const stats = statSync(path, { throwIfNoEntry: false });
  if (stats === undefined || !stats.isFile() || stats.mtimeMs < sinceMs) return null;
  return { path, changedAtMs: stats.mtimeMs };
}

export function filesChangedUnder(
  root: string,
  sinceMs: number,
  budget: ScanBudget,
): ChangedFile[] {
  const candidates = gitCandidatesUnder(root, budget) ?? walkedCandidatesUnder(root, budget);
  const changed: ChangedFile[] = [];
  for (const path of candidates.slice(0, budget.maxEntries)) {
    if (Date.now() > budget.deadlineMs) break;
    const file = changedFileAt(path, sinceMs);
    if (file !== null) changed.push(file);
  }
  return changed;
}

function gitCandidatesUnder(root: string, budget: ScanBudget): string[] | null {
  let listed: string;
  try {
    listed = execFileSync(
      'git',
      ['-C', root, 'ls-files', '-z', '--others', '--modified', '--exclude-standard'],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: Math.max(1, budget.deadlineMs - Date.now()),
        maxBuffer: gitOutputLimit,
      },
    );
  } catch {
    return null;
  }
  return listed
    .split('\0')
    .filter(
      (relative) => relative !== '' && !relative.split('/').slice(0, -1).some(isSkippedFolder),
    )
    .map((relative) => join(root, ...relative.split('/')));
}

function walkedCandidatesUnder(root: string, budget: ScanBudget): string[] {
  const files: string[] = [];
  const folders = [root];
  let seen = 0;
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    for (const entry of entriesOf(folder)) {
      seen += 1;
      if (seen > budget.maxEntries || Date.now() > budget.deadlineMs) return files;
      const path = folder + sep + entry.name;
      if (entry.isFile()) files.push(path);
      else if (entry.isDirectory() && !isSkippedFolder(entry.name) && !entry.name.startsWith('.')) {
        folders.push(path);
      }
    }
  }
  return files;
}

function entriesOf(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

function isSkippedFolder(name: string): boolean {
  return skippedFolders.has(name);
}
