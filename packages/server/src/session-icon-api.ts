import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { sessionIconsInUse } from '@tracker/core';
import { sessionImageIconOf } from '@tracker/core/types';
import { imageMimeOf } from './attachment-files.ts';
import { HttpError } from './http-json.ts';
import { created, type Route, type RouteContext, type RouteResult } from './routes.ts';

export const sessionIconSizeLimit = 256 * 1024;
export const unusedSessionIconLimit = 20;
const unusedSessionIconKeptMs = 60 * 60 * 1000;

const pngMime = 'image/png';
const yearInSeconds = 365 * 24 * 60 * 60;

export function sessionIconsFolder(home: string): string {
  return join(home, 'session-icons');
}

function sessionIconPath(home: string, contentHash: string): string {
  return join(sessionIconsFolder(home), `${contentHash}.png`);
}

export const sessionIconRoutes: readonly Route[] = [
  {
    method: 'POST',
    pattern: /^\/api\/session-icons$/,
    changesData: false,
    access: 'signed-in',
    rawBodyLimit: sessionIconSizeLimit,
    handle: receiveSessionIcon,
  },
  {
    method: 'GET',
    pattern: /^\/api\/session-icons\/([0-9a-f]{64})\.png$/,
    changesData: false,
    access: 'signed-in',
    handle: serveSessionIcon,
  },
];

function mediaTypeOf(contentType: string | null): string {
  return (contentType ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

function recentUnusedIconCount({ home, db }: RouteContext, now: number): number {
  const folder = sessionIconsFolder(home);
  if (!existsSync(folder)) return 0;
  const inUse = sessionIconsInUse(db);
  let recent = 0;
  for (const name of readdirSync(folder)) {
    const contentHash = name.endsWith('.png') ? name.slice(0, -'.png'.length) : null;
    if (contentHash === null || inUse.has(sessionImageIconOf(contentHash))) continue;
    const path = join(folder, name);
    if (now - statSync(path).mtimeMs < unusedSessionIconKeptMs) recent += 1;
    else rmSync(path, { force: true });
  }
  return recent;
}

function receiveSessionIcon(context: RouteContext): RouteResult {
  const { home, rawBody, contentType } = context;
  if (mediaTypeOf(contentType) !== pngMime) {
    throw new HttpError(415, 'Send the session photo as image/png');
  }
  const image = rawBody ?? Buffer.alloc(0);
  if (imageMimeOf(image) !== pngMime) {
    throw new HttpError(400, 'A session photo must be a PNG image');
  }
  const contentHash = createHash('sha256').update(image).digest('hex');
  const path = sessionIconPath(home, contentHash);
  if (!existsSync(path)) {
    if (recentUnusedIconCount(context, Date.now()) >= unusedSessionIconLimit) {
      throw new HttpError(429, 'Too many new session photos wait unused; try again in an hour');
    }
    mkdirSync(sessionIconsFolder(home), { recursive: true, mode: 0o700 });
    const draft = `${path}.${String(process.pid)}.draft`;
    writeFileSync(draft, image, { mode: 0o600 });
    chmodSync(draft, 0o600);
    renameSync(draft, path);
  }
  return created({ icon: sessionImageIconOf(contentHash) });
}

function serveSessionIcon({ home, params }: RouteContext): RouteResult {
  const path = sessionIconPath(home, params[0] ?? '');
  let size: number;
  try {
    size = statSync(path).size;
  } catch {
    throw new HttpError(404, 'No such session photo');
  }
  return {
    status: 200,
    body: null,
    servedFile: {
      path,
      size,
      headers: {
        'content-type': pngMime,
        'cache-control': `private, max-age=${String(yearInSeconds)}, immutable`,
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'",
      },
    },
  };
}
