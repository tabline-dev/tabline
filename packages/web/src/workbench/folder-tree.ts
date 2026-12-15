import type { FolderEntry, FolderListing } from '@tracker/core/types';
import { pathIsInsideFolder } from './spaces.ts';

export interface FolderTree {
  readonly root: string;
  readonly listings: ReadonlyMap<string, FolderListing>;
  readonly expanded: ReadonlySet<string>;
}

export interface FolderTreeRow {
  readonly path: string;
  readonly name: string;
  readonly depth: number;
  readonly expanded: boolean;
  readonly empty: boolean;
}

export interface FolderSearch {
  readonly folder: string;
  readonly partial: string;
}

function joined(folder: string, name: string): string {
  return folder.endsWith('/') ? `${folder}${name}` : `${folder}/${name}`;
}

function isWholePath(typed: string): boolean {
  return typed.startsWith('/') || typed === '~' || typed.startsWith('~/');
}

export function typedTargetOf(typed: string, selected: string | null): string {
  const target = typed.trim();
  return isWholePath(target) || selected === null ? target : joined(selected, target);
}

export function folderSearchOf(typed: string, selected: string | null): FolderSearch {
  const target = typedTargetOf(typed, selected);
  if (target === '~') return { folder: '~', partial: '' };
  const cut = target.lastIndexOf('/');
  if (cut === -1) return { folder: selected ?? '~', partial: target };
  return { folder: cut === 0 ? '/' : target.slice(0, cut), partial: target.slice(cut + 1) };
}

export function foldersMatching(
  folders: readonly FolderEntry[],
  partial: string,
): readonly FolderEntry[] {
  const wanted = partial.toLowerCase();
  const starting = folders.filter((entry) => entry.name.toLowerCase().startsWith(wanted));
  const containing = folders.filter(
    (entry) => !starting.includes(entry) && entry.name.toLowerCase().includes(wanted),
  );
  return [...starting, ...containing];
}

export function foldersAbove(path: string, root: string): readonly string[] {
  if (path === root || !pathIsInsideFolder(path, root)) return [];
  const start = root === '/' ? '' : root;
  const names = path
    .slice(start.length)
    .split('/')
    .filter((name) => name !== '');
  return names.map((_, index) =>
    index === 0 ? root : `${start}/${names.slice(0, index).join('/')}`,
  );
}

export function folderTreeRows(tree: FolderTree): readonly FolderTreeRow[] {
  const rowsUnder = (path: string, name: string, depth: number): readonly FolderTreeRow[] => {
    const listing = tree.listings.get(path);
    const expanded = listing !== undefined && tree.expanded.has(path);
    const row = { path, name, depth, expanded, empty: listing?.folders.length === 0 };
    if (!expanded) return [row];
    return [
      row,
      ...listing.folders.flatMap((entry) => rowsUnder(entry.path, entry.name, depth + 1)),
    ];
  };
  return rowsUnder(tree.root, tree.root, 0);
}

export function withFolderOpen(tree: FolderTree, path: string, open: boolean): FolderTree {
  const expanded = new Set(tree.expanded);
  if (open) expanded.add(path);
  else expanded.delete(path);
  return { ...tree, expanded };
}

export function folderNamed(parent: string, name: string): string {
  return joined(parent, name.trim());
}
