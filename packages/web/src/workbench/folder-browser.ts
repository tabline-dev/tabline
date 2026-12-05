import { comparablePath } from './spaces.ts';

export const recentFolderLimit = 8;

export interface Crumb {
  readonly label: string;
  readonly path: string;
}

export interface StartingPoint {
  readonly folder: string;
  readonly focusedName: string | null;
}

export function breadcrumbOf(path: string): Crumb[] {
  const names = path.split('/').filter((name) => name !== '');
  return [
    { label: '/', path: '/' },
    ...names.map((label, index) => ({ label, path: `/${names.slice(0, index + 1).join('/')}` })),
  ];
}

export function startingPointOf(rowPath: string): StartingPoint {
  const path = comparablePath(rowPath);
  if (path === '' || path === '~' || path === '/') {
    return { folder: path === '' ? '~' : path, focusedName: null };
  }
  const cut = path.lastIndexOf('/');
  if (cut === -1) return { folder: '~', focusedName: null };
  return { folder: cut === 0 ? '/' : path.slice(0, cut), focusedName: path.slice(cut + 1) };
}

export function recentChoicesOf(recent: readonly string[], chosen: readonly string[]): string[] {
  const taken = new Set(chosen.map(comparablePath));
  return recent.filter((folder) => !taken.has(comparablePath(folder))).slice(0, recentFolderLimit);
}
