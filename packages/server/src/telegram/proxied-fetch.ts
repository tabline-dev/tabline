import { request as httpRequest, type IncomingMessage } from 'node:http';
import { isIP, type Socket } from 'node:net';
import { type ConnectionOptions, connect as tlsConnect } from 'node:tls';
import { tunnelRequest } from '../proxy-check.ts';

export interface PostRequest {
  readonly method: 'POST';
  readonly body: FormData;
  readonly signal: AbortSignal;
}

export type Poster = (url: string, init: PostRequest) => Promise<Response>;

export class ProxyRefusedTunnel extends Error {
  readonly status: number | null;

  constructor(status: number | null) {
    super(`The proxy answered ${String(status)}`);
    this.status = status;
  }
}

export function fetchThroughProxy(proxy: URL, targetTls: ConnectionOptions = {}): Poster {
  return async (url, init) => {
    const { signal } = init;
    signal.throwIfAborted();
    const target = new URL(url);
    const encoded = new Request(target, { method: init.method, body: init.body });
    const body = Buffer.from(await encoded.arrayBuffer());
    const open: Socket[] = [];
    const abort = () => {
      for (const socket of open) socket.destroy();
    };
    signal.addEventListener('abort', abort, { once: true });
    try {
      signal.throwIfAborted();
      const tunnel = await openTunnel(proxy, target, signal);
      open.push(tunnel);
      signal.throwIfAborted();
      const socket =
        target.protocol === 'https:' ? await secured(tunnel, target, targetTls, open) : tunnel;
      return await exchange(socket, target, encoded.headers, body, signal);
    } finally {
      signal.removeEventListener('abort', abort);
      for (const socket of open) socket.destroy();
    }
  };
}

function portOf(target: URL): number {
  if (target.port !== '') return Number(target.port);
  return target.protocol === 'https:' ? 443 : 80;
}

function openTunnel(proxy: URL, target: URL, signal: AbortSignal): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const request = tunnelRequest(proxy, {
      host: target.hostname,
      port: portOf(target),
      proxyTls: {},
    });
    const abort = () => {
      request.destroy(signal.reason instanceof Error ? signal.reason : new Error('Aborted'));
    };
    signal.addEventListener('abort', abort, { once: true });
    const settle = () => {
      signal.removeEventListener('abort', abort);
    };
    request.on('connect', (response: IncomingMessage, socket: Socket, head: Buffer) => {
      settle();
      if (response.statusCode !== 200) {
        socket.destroy();
        reject(new ProxyRefusedTunnel(response.statusCode ?? null));
        return;
      }
      if (head.length > 0) socket.unshift(head);
      resolve(socket);
    });
    request.on('response', (response: IncomingMessage) => {
      settle();
      response.resume();
      reject(new ProxyRefusedTunnel(response.statusCode ?? null));
    });
    request.on('error', (error) => {
      settle();
      reject(error);
    });
    request.end();
  });
}

function secured(
  socket: Socket,
  target: URL,
  targetTls: ConnectionOptions,
  open: Socket[],
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const secure = tlsConnect({
      socket,
      host: target.hostname,
      ...(isIP(target.hostname) === 0 ? { servername: target.hostname } : {}),
      ...targetTls,
    });
    open.push(secure);
    secure.once('secureConnect', () => {
      secure.off('error', reject);
      secure.off('close', closed);
      resolve(secure);
    });
    const closed = () => {
      reject(new Error('The connection closed before TLS finished'));
    };
    secure.once('close', closed);
    secure.once('error', reject);
  });
}

function exchange(
  socket: Socket,
  target: URL,
  headers: Headers,
  body: Buffer,
  signal: AbortSignal,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      host: target.hostname,
      port: portOf(target),
      method: 'POST',
      path: `${target.pathname}${target.search}`,
      headers: {
        ...Object.fromEntries(headers),
        host: target.host,
        'content-length': String(body.length),
        connection: 'close',
      },
      createConnection: () => socket,
      signal,
    });
    request.on('response', (response: IncomingMessage) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => {
        resolve(
          new Response(chunks.length === 0 ? null : Buffer.concat(chunks), {
            status: response.statusCode ?? 502,
            headers: { 'content-type': response.headers['content-type'] ?? '' },
          }),
        );
      });
      response.on('error', reject);
    });
    request.on('error', reject);
    request.end(body);
  });
}
