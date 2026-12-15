import type { FolderEntry, FolderListing } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import {
  folderSearchOf,
  foldersAbove,
  foldersMatching,
  folderTreeRows,
  typedTargetOf,
} from '../src/workbench/folder-tree.ts';

function entry(path: string): FolderEntry {
  return { name: path.slice(path.lastIndexOf('/') + 1), path, hidden: false };
}

function listing(path: string, folders: readonly string[]): [string, FolderListing] {
  return [
    path,
    { path, parent: null, truncated: false, folders: folders.map((name) => entry(name)) },
  ];
}

describe('folder tree', () => {
  it('shows the folders of expanded folders one level deeper', () => {
    const rows = folderTreeRows({
      root: '/me',
      listings: new Map([
        listing('/me', ['/me/code', '/me/docs']),
        listing('/me/code', ['/me/code/app']),
        listing('/me/docs', []),
      ]),
      expanded: new Set(['/me', '/me/code']),
    });
    expect(rows.map((row) => [row.name, row.depth, row.expanded, row.empty])).toEqual([
      ['/me', 0, true, false],
      ['code', 1, true, false],
      ['app', 2, false, false],
      ['docs', 1, false, true],
    ]);
  });

  it('names every folder between the root and a path', () => {
    expect(foldersAbove('/me/code/app', '/me')).toEqual(['/me', '/me/code']);
    expect(foldersAbove('/srv/app', '/')).toEqual(['/', '/srv']);
    expect(foldersAbove('/me', '/me')).toEqual([]);
    expect(foldersAbove('/srv', '/me')).toEqual([]);
  });

  it('looks for the last typed name in the folder before it', () => {
    expect(folderSearchOf('/me/co', '/me')).toEqual({ folder: '/me', partial: 'co' });
    expect(folderSearchOf('/sr', '/me')).toEqual({ folder: '/', partial: 'sr' });
    expect(folderSearchOf('~/code/', null)).toEqual({ folder: '~/code', partial: '' });
    expect(folderSearchOf('~', '/srv')).toEqual({ folder: '~', partial: '' });
  });

  it('takes a typed name without a slash as a folder inside the chosen one', () => {
    expect(folderSearchOf('ap', '/me/code')).toEqual({ folder: '/me/code', partial: 'ap' });
    expect(typedTargetOf(' app ', '/me/code')).toBe('/me/code/app');
    expect(typedTargetOf('srv', '/')).toBe('/srv');
  });

  it('puts folders that start with the typed letters before those that contain them', () => {
    const folders = ['/me/webapp', '/me/App', '/me/docs'].map(entry);
    expect(foldersMatching(folders, 'app').map((found) => found.name)).toEqual(['App', 'webapp']);
  });
});
