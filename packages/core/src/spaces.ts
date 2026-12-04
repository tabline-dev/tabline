import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import {
  SpaceFolderInvalid,
  SpaceNameMissing,
  SpaceNameTaken,
  SpaceNeedsFolder,
  SpaceNotFound,
} from './errors.ts';
import { inTransaction } from './transaction.ts';
import type { Space } from './types.ts';

export interface SpaceInput {
  readonly name: string;
  readonly folders: readonly string[];
}

export interface SpaceChanges {
  readonly name?: string;
  readonly folders?: readonly string[];
}

export function pathIsInsideFolder(path: string, folder: string): boolean {
  return folder === '/' || path === folder || path.startsWith(`${folder}/`);
}

export function pathIsInSpace(path: string, space: Space): boolean {
  return space.folders.some((folder) => pathIsInsideFolder(path, folder));
}

export function spaceMembershipSql(pathExpression: string, spaceIdParameter: string): string {
  return `EXISTS (
    SELECT 1 FROM space_folder
    WHERE space_folder.space_id = ${spaceIdParameter}
      AND (space_folder.path = '/'
        OR ${pathExpression} = space_folder.path
        OR substr(${pathExpression}, 1, length(space_folder.path) + 1) = space_folder.path || '/')
  )`;
}

function expandedHome(folder: string, home: string): string {
  if (folder === '~') return home;
  if (folder.startsWith('~/')) return join(home, folder.slice(2));
  return folder;
}

export function resolveSpaceFolder(raw: string, home: string): string {
  const typed = raw.trim();
  const expanded = expandedHome(typed, home);
  if (!isAbsolute(expanded)) throw new SpaceFolderInvalid(typed, 'is not an absolute path');
  const folder = resolve(expanded);
  const facts = statSync(folder, { throwIfNoEntry: false });
  if (facts === undefined) throw new SpaceFolderInvalid(folder, 'does not exist');
  if (!facts.isDirectory()) throw new SpaceFolderInvalid(folder, 'is not a folder');
  return realpathSync(folder);
}

export function resolveSpaceFolders(
  raw: readonly string[],
  home: string,
  storedFolders: readonly string[] = [],
): string[] {
  return raw.map((folder) =>
    storedFolders.includes(folder.trim()) ? folder.trim() : resolveSpaceFolder(folder, home),
  );
}

export function realPathOf(path: string): string {
  const absolute = resolve(path);
  try {
    return realpathSync(absolute);
  } catch {
    return absolute;
  }
}

function spaceNameOf(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new SpaceNameMissing();
  return trimmed;
}

function distinctFolders(folders: readonly string[]): string[] {
  if (folders.length === 0) throw new SpaceNeedsFolder();
  return [...new Set(folders)];
}

function requireFreeName(db: DatabaseSync, name: string, ownId: number | null): void {
  const holder = findSpaceByName(db, name);
  if (holder !== undefined && holder.id !== ownId) throw new SpaceNameTaken(name);
}

function writeFolders(db: DatabaseSync, spaceId: number, folders: readonly string[]): void {
  db.prepare('DELETE FROM space_folder WHERE space_id = ?').run(spaceId);
  const insert = db.prepare('INSERT INTO space_folder (space_id, path) VALUES (?, ?)');
  for (const folder of folders) insert.run(spaceId, folder);
}

export function createSpace(db: DatabaseSync, input: SpaceInput): Space {
  const name = spaceNameOf(input.name);
  const folders = distinctFolders(input.folders);
  return inTransaction(db, () => {
    requireFreeName(db, name, null);
    const row = db.prepare('INSERT INTO space (name) VALUES (?) RETURNING id').get(name);
    const spaceId = column.integer(
      column.requireRow(row, () => new TypeError(`No space row for ${name}`)),
      'id',
    );
    writeFolders(db, spaceId, folders);
    return getSpace(db, spaceId);
  });
}

export function updateSpace(db: DatabaseSync, spaceId: number, changes: SpaceChanges): Space {
  const name = changes.name === undefined ? undefined : spaceNameOf(changes.name);
  const folders = changes.folders === undefined ? undefined : distinctFolders(changes.folders);
  return inTransaction(db, () => {
    getSpace(db, spaceId);
    if (name !== undefined) {
      requireFreeName(db, name, spaceId);
      db.prepare('UPDATE space SET name = ? WHERE id = ?').run(name, spaceId);
    }
    if (folders !== undefined) writeFolders(db, spaceId, folders);
    return getSpace(db, spaceId);
  });
}

export function deleteSpace(db: DatabaseSync, spaceId: number): void {
  const result = db.prepare('DELETE FROM space WHERE id = ?').run(spaceId);
  if (result.changes === 0) throw new SpaceNotFound(spaceId);
}

export function getSpace(db: DatabaseSync, spaceId: number): Space {
  const row = db.prepare('SELECT * FROM space WHERE id = ?').get(spaceId);
  return toSpace(
    db,
    column.requireRow(row, () => new SpaceNotFound(spaceId)),
  );
}

export function findSpaceByName(db: DatabaseSync, name: string): Space | undefined {
  const row = db.prepare('SELECT * FROM space WHERE name = ?').get(name.trim());
  return row === undefined ? undefined : toSpace(db, row);
}

export function listSpaces(db: DatabaseSync): Space[] {
  return db
    .prepare('SELECT * FROM space ORDER BY name, id')
    .all()
    .map((row) => toSpace(db, row));
}

function foldersOf(db: DatabaseSync, spaceId: number): string[] {
  return db
    .prepare('SELECT path FROM space_folder WHERE space_id = ? ORDER BY rowid')
    .all(spaceId)
    .map((row) => column.text(row, 'path'));
}

function toSpace(db: DatabaseSync, row: column.Row): Space {
  const id = column.integer(row, 'id');
  return {
    id,
    name: column.text(row, 'name'),
    folders: foldersOf(db, id),
    createdAt: column.text(row, 'created_at'),
  };
}
