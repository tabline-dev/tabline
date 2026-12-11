import { createServer as createHttpServer, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import {
  type AddressInfo,
  connect,
  createServer as createNetServer,
  type Server as NetServer,
  type Socket,
} from 'node:net';
import { afterEach } from 'vitest';
import type { ProxyCheckTarget } from '../src/proxy-check.ts';
import type { TestCertificate } from './test-certificate.ts';

export interface Seen {
  readonly requests: { url: string; authorization: string | null; apiKey: string | null }[];
  readonly proxyAuthorizations: (string | null)[];
  readonly tunnels: string[];
}

const openServers: Server[] = [];
const openSockets: Socket[] = [];

const openNetServers: NetServer[] = [];

afterEach(async () => {
  for (const socket of openSockets.splice(0)) socket.destroy();
  await Promise.all(
    openNetServers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => {
            resolve();
          });
        }),
    ),
  );
  await Promise.all(
    openServers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => {
            resolve();
          });
        }),
    ),
  );
});

async function listening(server: Server): Promise<number> {
  openServers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return (server.address() as AddressInfo).port;
}

export async function silentUpstream(greeting = ''): Promise<number> {
  const server = createNetServer((socket) => {
    openSockets.push(socket);
    if (greeting !== '') socket.once('data', () => socket.write(greeting));
  });
  openNetServers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return (server.address() as AddressInfo).port;
}

export async function closedPort(): Promise<number> {
  const server = createHttpServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  return port;
}

export function fakeAnthropic(
  certificate: TestCertificate,
  status: number,
  seen: Seen,
): Promise<number> {
  return listening(
    createHttpsServer(certificate, (request, response) => {
      seen.requests.push({
        url: `${request.method ?? ''} ${request.url ?? ''}`,
        authorization: request.headers.authorization ?? null,
        apiKey: (request.headers['x-api-key'] as string | undefined) ?? null,
      });
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end('{}');
    }),
  );
}

export interface FakeProxyOptions {
  readonly credentials?: string;
  readonly answer?: number;
  readonly silent?: boolean;
  readonly tls?: TestCertificate;
}

export function fakeProxy(seen: Seen, options: FakeProxyOptions = {}): Promise<number> {
  const server = options.tls === undefined ? createHttpServer() : createHttpsServer(options.tls);
  server.on('connect', (request, client: Socket, head: Buffer) => {
    openSockets.push(client);
    const authorization = request.headers['proxy-authorization'] ?? null;
    seen.proxyAuthorizations.push(authorization);
    seen.tunnels.push(request.url ?? '');
    if (options.silent === true) return;
    if (
      options.credentials !== undefined &&
      authorization !== `Basic ${Buffer.from(options.credentials).toString('base64')}`
    ) {
      client.end(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\nContent-Length: 0\r\n\r\n',
      );
      return;
    }
    if (options.answer !== undefined) {
      client.end(`HTTP/1.1 ${String(options.answer)} Refused\r\nContent-Length: 0\r\n\r\n`);
      return;
    }
    const [host = '', port = ''] = (request.url ?? '').split(':');
    const upstream = connect(Number(port), host, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    openSockets.push(upstream);
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
  });
  return listening(server);
}

export function newSeen(): Seen {
  return { requests: [], proxyAuthorizations: [], tunnels: [] };
}

export function localTarget(
  certificate: TestCertificate,
  port: number,
  timeoutMs = 3000,
): ProxyCheckTarget {
  return {
    host: '127.0.0.1',
    port,
    upstreamTls: { ca: certificate.cert },
    proxyTls: { ca: certificate.cert },
    timeoutMs,
  };
}
