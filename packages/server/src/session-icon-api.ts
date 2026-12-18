import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sessionImageIconOf } from '@tracker/core/types';
import { imageMimeOf } from './attachment-files.ts';
import { HttpError } from './http-json.ts';
import { created, type Route, type RouteContext, type RouteResult } from './routes.ts';

export const sessionIconSizeLimit = 256 * 1024;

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

function receiveSessionIcon({ home, rawBody, contentType }: RouteContext): RouteResult {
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
