import { spawnSync } from 'node:child_process';
import { type Dirent, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { pathIsInsideFolder } from '@tracker/core';

export interface ChangedFile {
  readonly path: string;
  readonly changedAtMs: number;
}

export interface ScanBudget {
  readonly deadlineMs: number;
  readonly maxEntries: number;
}

type GitListing =
  | { readonly kind: 'listed'; readonly paths: string[] }
  | { readonly kind: 'timed out' }
  | { readonly kind: 'not a repository' };

const skippedFolders: ReadonlySet<string> = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  'coverage',
]);

const gitOutputLimit = 16 * 1024 * 1024;
const walkDepthLimit = 4;
const projectsInAFolderOfProjects = 2;

export function changedFileAt(path: string, sinceMs: number): ChangedFile | null {
  const stats = statSync(path, { throwIfNoEntry: false });
  if (stats === undefined || !stats.isFile()) return null;
  const changedAtMs = Math.max(stats.mtimeMs, stats.ctimeMs);
  return changedAtMs < sinceMs ? null : { path, changedAtMs };
}

export function filesChangedUnder(
  root: string,
  home: string,
  sinceMs: number,
  budget: ScanBudget,
): ChangedFile[] {
  const listing = gitListingOf(root, budget);
  if (listing.kind === 'timed out') return [];
  const candidates =
    listing.kind === 'listed' ? listing.paths : walkedCandidatesUnder(root, home, budget);
  const changed: ChangedFile[] = [];
  for (const path of candidates.slice(0, budget.maxEntries)) {
    if (Date.now() > budget.deadlineMs) break;
    const file = changedFileAt(path, sinceMs);
    if (file !== null) changed.push(file);
  }
  return changed;
}

function gitListingOf(root: string, budget: ScanBudget): GitListing {
  const listed = spawnSync(
    'git',
    ['--no-optional-locks', '-C', root, 'status', '--porcelain=v1', '-z', '--untracked-files=all'],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: Math.max(1, budget.deadlineMs - Date.now()),
      maxBuffer: gitOutputLimit,
    },
  );
  if (listed.error !== undefined && 'code' in listed.error && listed.error.code === 'ETIMEDOUT') {
    return { kind: 'timed out' };
  }
  if (listed.status !== 0) return { kind: 'not a repository' };
  return { kind: 'listed', paths: statusPathsOf(listed.stdout, root) };
}

function statusPathsOf(porcelain: string, root: string): string[] {
  const entries = porcelain.split('\0');
  const paths: string[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] ?? '';
    if (entry.length < 4) continue;
    const status = entry.slice(0, 2);
    if (status.includes('R') || status.includes('C')) index += 1;
    const relative = entry.slice(3);
    if (!relative.split('/').slice(0, -1).some(isSkippedFolder)) {
      paths.push(join(root, ...relative.split('/')));
    }
  }
  return paths;
}

function walkedCandidatesUnder(root: string, home: string, budget: ScanBudget): string[] {
  if (pathIsInsideFolder(resolve(home), resolve(root)) || holdsSeveralProjects(root)) return [];
  const files: string[] = [];
  const folders = [{ path: root, depth: 0 }];
  let seen = 0;
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    for (const entry of entriesOf(folder.path)) {
      seen += 1;
      if (seen > budget.maxEntries || Date.now() > budget.deadlineMs) return files;
      if (entry.name.startsWith('.')) continue;
      const path = folder.path + sep + entry.name;
      if (entry.isFile()) files.push(path);
      else if (
        entry.isDirectory() &&
        !isSkippedFolder(entry.name) &&
        folder.depth < walkDepthLimit
      ) {
        folders.push({ path, depth: folder.depth + 1 });
      }
    }
  }
  return files;
}

function holdsSeveralProjects(root: string): boolean {
  const projects = entriesOf(root).filter(
    (entry) => entry.isDirectory() && existsSync(join(root, entry.name, '.git')),
  );
  return projects.length >= projectsInAFolderOfProjects;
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
