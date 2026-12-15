import { existsSync, readFileSync, statSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const contentTypes: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
};

export const securityHeaders = {
  'content-security-policy':
    "default-src 'self'; img-src 'self' blob: data:; frame-src blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

export const notBuiltMessage =
  'The board is not built yet. Run `npm run build` in the Tabline repository, then reload.';

export function serveStatic(
  method: string,
  response: ServerResponse,
  webRoot: string | null,
  pathname: string,
): void {
  if (method !== 'GET' && method !== 'HEAD') {
    response.writeHead(405, {
      ...securityHeaders,
      allow: 'GET, HEAD',
      'content-type': 'text/plain; charset=utf-8',
    });
    response.end('Method not allowed');
    return;
  }
  const send = (body: string | Buffer): void => {
    response.end(method === 'HEAD' ? undefined : body);
  };
  const indexPath = webRoot === null ? null : join(webRoot, 'index.html');
  if (webRoot === null || indexPath === null || !existsSync(indexPath)) {
    response.writeHead(503, { ...securityHeaders, 'content-type': 'text/plain; charset=utf-8' });
    send(notBuiltMessage);
    return;
  }
  const file = fileFor(webRoot, pathname);
  if (file === null) {
    response.writeHead(404, { ...securityHeaders, 'content-type': 'text/plain; charset=utf-8' });
    send('Not found');
    return;
  }
  if (file === indexPath || !existsSync(file) || !statSync(file).isFile()) {
    sendPage(response, send, indexPath);
    return;
  }
  const content = readFileSync(file);
  response.writeHead(200, {
    ...securityHeaders,
    'content-type': contentTypes[extname(file)] ?? 'application/octet-stream',
  });
  send(content);
}

export function isServableFile(webRoot: string | null, pathname: string): boolean {
  if (webRoot === null) return false;
  const file = fileFor(webRoot, pathname);
  return file !== null && existsSync(file) && statSync(file).isFile();
}

function fileFor(webRoot: string, pathname: string): string | null {
  let relative: string;
  try {
    relative = decodeURIComponent(pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
  const root = resolve(webRoot);
  const file = resolve(root, relative === '' ? 'index.html' : relative);
  if (relative.split('/').some((segment) => segment.startsWith('.'))) return null;
  return file === root || file.startsWith(`${root}${sep}`) ? file : null;
}

function sendPage(response: ServerResponse, send: (body: string) => void, indexPath: string): void {
  response.writeHead(200, {
    ...securityHeaders,
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  });
  send(readFileSync(indexPath, 'utf8'));
}
