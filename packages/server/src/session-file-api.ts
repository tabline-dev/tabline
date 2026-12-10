import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, relative } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  getProject,
  getSession,
  getSessionFile,
  pathIsInsideFolder,
  type SessionFile,
  type SessionFileEntry,
  sessionFilesOf,
} from '@tracker/core';
import { contentDisposition } from './attachment-files.ts';
import { numberParam, sessionIdParam } from './fields.ts';
import { HttpError } from './http-json.ts';
import { ok, type Route, type RouteContext, type RouteResult } from './routes.ts';

export const sessionFileRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/sessions\/([^/]+)\/files$/,
    changesData: false,
    access: { session: 0 },
    handle: ({ db, params }) => ok(sessionFileEntries(db, sessionIdParam(params, 0, 'session'))),
  },
  {
    method: 'GET',
    pattern: /^\/api\/files\/([1-9][0-9]{0,14})\/download$/,
    changesData: false,
    access: { sessionFile: 0 },
    handle: serveSessionFile,
  },
];

export function sessionFileEntries(db: DatabaseSync, sessionId: string): SessionFileEntry[] {
  const session = getSession(db, sessionId);
  const folder = session.cwd ?? getProject(db, session.projectId).path;
  return sessionFilesOf(db, sessionId).map((file) => entryOf(file, folder));
}

function entryOf(file: SessionFile, sessionFolder: string): SessionFileEntry {
  const size = regularFileSizeOf(file.path);
  const folder = dirname(file.path);
  return {
    id: file.id,
    name: basename(file.path),
    dir: pathIsInsideFolder(folder, sessionFolder) ? relative(sessionFolder, folder) : folder,
    size,
    exists: size !== null,
    lastChangedAt: file.lastChangedAt,
    offered: file.offeredAt !== null,
    title: file.title,
  };
}

export function regularFileSizeOf(path: string): number | null {
  try {
    const stats = statSync(path);
    return stats.isFile() ? stats.size : null;
  } catch {
    return null;
  }
}

function serveSessionFile({ db, params }: RouteContext): RouteResult {
  const file = getSessionFile(db, numberParam(params, 0));
  const gone = new HttpError(404, `The file of session file ${String(file.id)} is gone`);
  let realPath: string;
  try {
    realPath = realpathSync(file.path);
  } catch {
    throw gone;
  }
  const size = regularFileSizeOf(realPath);
  if (size === null) throw gone;
  return {
    status: 200,
    body: null,
    servedFile: {
      path: realPath,
      size,
      headers: {
        'content-type': 'application/octet-stream',
        'content-disposition': contentDisposition('attachment', basename(file.path)),
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
      },
    },
  };
}
