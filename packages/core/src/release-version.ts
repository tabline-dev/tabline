import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReleaseNotes } from './types.ts';

export const publishedPackageName = '@tabline-dev/tabline';

export type InstallKind = 'npm-package' | 'source-checkout';

export const packageRoot = fileURLToPath(new URL('../../../', import.meta.url));

function readManifest(root: string): unknown {
  return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
}

export function packageVersion(root: string = packageRoot): string {
  const manifest = readManifest(root);
  const version =
    typeof manifest === 'object' && manifest !== null && 'version' in manifest
      ? manifest.version
      : undefined;
  if (typeof version !== 'string') throw new Error('The package manifest names no version');
  return version;
}

export const noReleaseNotes: ReleaseNotes = { added: [], fixed: [] };

function noteLinesOf(lines: unknown): readonly string[] {
  if (!Array.isArray(lines)) return [];
  return lines.filter((line): line is string => typeof line === 'string' && line.trim() !== '');
}

export function releaseNotesOf(manifest: unknown): ReleaseNotes {
  if (typeof manifest !== 'object' || manifest === null || !('releaseNotes' in manifest)) {
    return noReleaseNotes;
  }
  const notes = manifest.releaseNotes;
  if (typeof notes !== 'object' || notes === null) return noReleaseNotes;
  return {
    added: noteLinesOf('added' in notes ? notes.added : undefined),
    fixed: noteLinesOf('fixed' in notes ? notes.fixed : undefined),
  };
}

export function packageReleaseNotes(root: string = packageRoot): ReleaseNotes {
  return releaseNotesOf(readManifest(root));
}

export function installKindOf(root: string = packageRoot): InstallKind {
  return existsSync(join(root, '.git')) ? 'source-checkout' : 'npm-package';
}

interface ParsedVersion {
  readonly numbers: readonly [number, number, number];
  readonly prerelease: string | null;
}

const versionPattern = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseVersion(version: string): ParsedVersion | null {
  const match = versionPattern.exec(version.trim());
  if (match === null) return null;
  return {
    numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ?? null,
  };
}

function comparePrereleases(candidate: string | null, current: string | null): number {
  if (candidate === current) return 0;
  if (candidate === null) return 1;
  if (current === null) return -1;
  return candidate.localeCompare(current, 'en', { numeric: true });
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const installed = parseVersion(current);
  if (next === null || installed === null) return false;
  for (const [index, part] of next.numbers.entries()) {
    const installedPart = installed.numbers[index] ?? 0;
    if (part !== installedPart) return part > installedPart;
  }
  return comparePrereleases(next.prerelease, installed.prerelease) > 0;
}
