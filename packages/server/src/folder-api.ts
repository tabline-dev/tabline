import { type Dirent, existsSync, mkdirSync, readdirSync, type Stats, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { expandedHome, listSessionFoldersByRecency } from '@tracker/core';
import type { FolderEntry, FolderListing } from '@tracker/core/types';
import { requiredQueryText, requiredText } from './fields.ts';
import { HttpError } from './http-json.ts';
import { allowsFolder, notForThisDevice, requireAllowedFolder, startsSessionsIn } from './reach.ts';
import { created, ok, type Route } from './routes.ts';

export const folderListingLimit = 1000;
export const recentFolderLimit = 50;

function errorCodeOf(error: unknown): string | null {
  return error instanceof Error && 'code' in error ? String(error.code) : null;
}

function refusalOf(error: unknown, folder: string): HttpError {
  const code = errorCodeOf(error);
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return new HttpError(404, `${folder} does not exist`);
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return new HttpError(403, `${folder} cannot be read by the board's user`);
  }
  return new HttpError(500, `${folder} could not be read`);
}

function statOrRefuse(folder: string): Stats {
  try {
    return statSync(folder);
  } catch (error) {
    throw refusalOf(error, folder);
  }
}

function entriesOrRefuse(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true });
  } catch (error) {
    throw refusalOf(error, folder);
  }
}

function isFolderOrLinkToFolder(entry: Dirent, path: string): boolean {
  if (entry.isDirectory()) return true;
  if (!entry.isSymbolicLink()) return false;
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function byNameIgnoringCase(left: FolderEntry, right: FolderEntry): number {
  const leftName = left.name.toLowerCase();
  const rightName = right.name.toLowerCase();
  if (leftName !== rightName) return leftName < rightName ? -1 : 1;
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
}

function absoluteFolderOf(typed: string, userHome: string): string {
  const expanded = expandedHome(typed.trim(), userHome);
  if (!isAbsolute(expanded)) throw new HttpError(400, `${typed.trim()} is not an absolute path`);
  return resolve(expanded);
}

function nearestExistingFolder(path: string): string {
  return existsSync(path) ? path : nearestExistingFolder(dirname(path));
}

function createFolder(folder: string): void {
  if (existsSync(folder)) throw new HttpError(409, `${folder} already exists`);
  try {
    mkdirSync(folder, { recursive: true });
  } catch (error) {
    const code = errorCodeOf(error);
    if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
      throw new HttpError(403, `The board's user may not create ${folder}`);
    }
    throw new HttpError(400, `${folder} could not be created`);
  }
}

export function listFolder(typed: string, userHome: string, includeHidden: boolean): FolderListing {
  const folder = absoluteFolderOf(typed, userHome);
  if (!statOrRefuse(folder).isDirectory()) throw new HttpError(400, `${folder} is not a folder`);
  const folders = entriesOrRefuse(folder)
    .map((entry) => ({ entry, path: join(folder, entry.name) }))
    .filter(({ entry, path }) => isFolderOrLinkToFolder(entry, path))
    .map(({ entry, path }) => ({ name: entry.name, path, hidden: entry.name.startsWith('.') }))
    .filter((entry) => includeHidden || !entry.hidden)
    .sort(byNameIgnoringCase);
  return {
    path: folder,
    parent: folder === '/' ? null : dirname(folder),
    truncated: folders.length > folderListingLimit,
    folders: folders.slice(0, folderListingLimit),
  };
}

function existsAsFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function existingFoldersOf(folders: readonly string[], limit: number): string[] {
  const existing: string[] = [];
  for (const folder of folders) {
    if (existing.length === limit) break;
    if (existsAsFolder(folder)) existing.push(folder);
  }
  return existing;
}

export const folderRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/folders$/,
    changesData: false,
    access: 'starts-sessions',
    handle: ({ query, userHome, reach }) => {
      const listing = listFolder(
        requiredQueryText(query, 'path'),
        userHome,
        query.get('hidden') === '1',
      );
      if (!allowsFolder(reach, listing.path)) {
        throw new HttpError(403, notForThisDevice, 'folder-not-allowed');
      }
      return ok(listing);
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/folders$/,
    changesData: false,
    access: 'starts-sessions',
    handle: ({ body, userHome, reach }) => {
      const folder = absoluteFolderOf(requiredText(body, 'path'), userHome);
      requireAllowedFolder(reach, nearestExistingFolder(folder));
      createFolder(folder);
      return created(listFolder(folder, userHome, false));
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/recent-folders$/,
    changesData: false,
    access: 'filtered-by-reach',
    handle: ({ db, reach }) =>
      ok(
        existingFoldersOf(
          listSessionFoldersByRecency(db).filter((folder) => startsSessionsIn(reach, folder)),
          recentFolderLimit,
        ),
      ),
  },
];
