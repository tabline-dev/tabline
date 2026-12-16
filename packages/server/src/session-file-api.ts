import { realpathSync, statSync } from 'node:fs';
import { basename, dirname, relative } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  activeDeviceHashes,
  getCard,
  getProject,
  getSession,
  getSessionFile,
  pathIsInsideFolder,
  type SessionFile,
  type SessionFileEntry,
  SessionFileNotFound,
  sessionFilesOf,
  sessionsOfCard,
} from '@tracker/core';
import type { CardFileEntry, Session, Viewer } from '@tracker/core/types';
import { contentDisposition } from './attachment-files.ts';
import type { RedeemedTicket, TicketHolder } from './download-tickets.ts';
import { numberParam, sessionIdParam } from './fields.ts';
import { HttpError } from './http-json.ts';
import { guardReach, type Reach, reachOfDeviceId, seesSession } from './reach.ts';
import { ticketDownloadPath } from './remote-admission.ts';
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
    pattern: /^\/api\/cards\/(\d+)\/files$/,
    changesData: false,
    access: { card: 0 },
    handle: ({ db, params, reach }) => ok(cardFileEntries(db, numberParam(params, 0), reach)),
  },
  {
    method: 'GET',
    pattern: /^\/api\/files\/([1-9][0-9]{0,14})\/download$/,
    changesData: false,
    access: { sessionFile: 0 },
    handle: ({ db, params }) => servedSessionFile(db, numberParam(params, 0)),
  },
  {
    method: 'POST',
    pattern: /^\/api\/files\/([1-9][0-9]{0,14})\/ticket$/,
    changesData: false,
    access: { sessionFile: 0 },
    handle: issueDownloadTicket,
  },
  {
    method: 'POST',
    pattern: /^\/api\/files\/([1-9][0-9]{0,14})\/open$/,
    changesData: false,
    access: 'board-machine',
    handle: openOnDesktop,
  },
  {
    method: 'GET',
    pattern: /^\/api\/files\/download$/,
    changesData: false,
    access: 'anyone',
    handle: serveTicketDownload,
  },
];

function issueDownloadTicket({ db, params, reach, downloadTickets }: RouteContext): RouteResult {
  const file = getSessionFile(db, numberParam(params, 0));
  const holder = holderOf(db, reach);
  const ticket = downloadTickets.issue(file.id, holder);
  return ok({ url: `${ticketDownloadPath}?${new URLSearchParams({ ticket }).toString()}` });
}

async function openOnDesktop({ db, params, desktopFiles }: RouteContext): Promise<RouteResult> {
  const { realPath } = presentFile(getSessionFile(db, numberParam(params, 0)));
  if (!desktopFiles.available) {
    throw new HttpError(409, 'The board has no desktop to open files on');
  }
  const opening = await desktopFiles.open(realPath);
  if (opening === 'is-a-program') {
    throw new HttpError(409, 'This file would run as a program, so the board does not open it');
  }
  if (opening === 'failed') throw new HttpError(409, 'No program on this computer opened the file');
  return ok({ opened: true });
}

function holderOf(db: DatabaseSync, reach: Reach): TicketHolder {
  const { deviceId } = reach;
  if (deviceId === null) return { kind: 'board' };
  const device = activeDeviceHashes(db).find((candidate) => candidate.id === deviceId);
  if (device === undefined) throw new HttpError(401, 'This device is no longer signed in');
  return { kind: 'device', deviceId, tokenHash: device.tokenHash };
}

function serveTicketDownload({ db, query, viewer, downloadTickets }: RouteContext): RouteResult {
  const redeemed = downloadTickets.redeem(query.get('ticket') ?? '');
  if (redeemed === null || !holderMayStillDownload(db, redeemed, viewer)) {
    throw new HttpError(404, 'This download link has expired or was already used');
  }
  return servedSessionFile(db, redeemed.fileId);
}

function holderMayStillDownload(
  db: DatabaseSync,
  redeemed: RedeemedTicket,
  viewer: Viewer,
): boolean {
  const { holder, fileId } = redeemed;
  if (holder.kind === 'board') return viewer === 'local';
  if (viewer !== 'remote') return false;
  const active = activeDeviceHashes(db).find((device) => device.id === holder.deviceId);
  if (active?.tokenHash !== holder.tokenHash) return false;
  try {
    guardReach(db, reachOfDeviceId(db, holder.deviceId), { sessionFile: 0 }, [String(fileId)]);
    return true;
  } catch (error) {
    if (error instanceof SessionFileNotFound) return false;
    throw error;
  }
}

export function sessionFileEntries(db: DatabaseSync, sessionId: string): SessionFileEntry[] {
  const session = getSession(db, sessionId);
  return sessionFilesOf(db, sessionId).map((file) => entryOf(file, folderOf(db, session)));
}

function cardFileEntries(db: DatabaseSync, cardId: number, reach: Reach): CardFileEntry[] {
  getCard(db, cardId);
  return sessionsOfCard(db, cardId)
    .filter((session) => seesSession(reach, session.id))
    .flatMap((session) => {
      const folder = folderOf(db, session);
      return sessionFilesOf(db, session.id).map((file) => ({
        ...entryOf(file, folder),
        sessionId: session.id,
        sessionTitle: session.title,
      }));
    })
    .sort(
      (first, second) =>
        second.lastChangedAt.localeCompare(first.lastChangedAt) || second.id - first.id,
    );
}

function folderOf(db: DatabaseSync, session: Session): string {
  return session.cwd ?? getProject(db, session.projectId).path;
}

function entryOf(file: SessionFile, sessionFolder: string): SessionFileEntry {
  const size = regularFileSizeOf(file.path);
  const folder = dirname(file.path);
  return {
    id: file.id,
    name: basename(file.path),
    dir: pathIsInsideFolder(folder, sessionFolder) ? relative(sessionFolder, folder) : folder,
    path: file.path,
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

function presentFile(file: SessionFile): { readonly realPath: string; readonly size: number } {
  const gone = new HttpError(404, `The file of session file ${String(file.id)} is gone`);
  let realPath: string;
  try {
    realPath = realpathSync(file.path);
  } catch {
    throw gone;
  }
  const size = regularFileSizeOf(realPath);
  if (size === null) throw gone;
  return { realPath, size };
}

function servedSessionFile(db: DatabaseSync, fileId: number): RouteResult {
  const file = getSessionFile(db, fileId);
  const { realPath, size } = presentFile(file);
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
