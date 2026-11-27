import { mkdtempSync } from 'node:fs';
import { type IncomingHttpHeaders, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { databasePath, openDatabase } from '@tracker/core';
import { onTestFinished } from 'vitest';
import { startServer } from '../src/index.ts';

export interface ApiResponse {
  readonly status: number;
  readonly body: unknown;
}

export interface TestServer {
  readonly url: string;
  readonly token: string;
  readonly home: string;
  readonly seed: DatabaseSync;
  readonly api: (method: string, path: string, body?: unknown) => Promise<ApiResponse>;
}

export interface TestServerOptions {
  readonly home?: string;
  readonly webRoot?: string | null;
  readonly allowedOrigins?: readonly string[];
}

export function tempHome(): string {
  return mkdtempSync(join(tmpdir(), 'trk-server-'));
}

export async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const home = options.home ?? tempHome();
  const server = await startServer({
    home,
    port: 0,
    webRoot: options.webRoot ?? null,
    allowedOrigins: options.allowedOrigins ?? [],
    changePollMs: 50,
  });
  const seed = openDatabase(databasePath(home));
  onTestFinished(async () => {
    seed.close();
    await server.close();
  });
  return {
    url: server.url,
    token: server.token,
    home,
    seed,
    api: async (method, path, body) => {
      const response = await fetch(`${server.url}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${server.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? null : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    },
  };
}

export interface RawRequest {
  readonly method?: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export function rawRequest(
  url: string,
  options: RawRequest,
): Promise<{ status: number; body: string; headers: IncomingHttpHeaders }> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: target.hostname,
        port: target.port,
        method: options.method ?? 'GET',
        path: options.path,
        headers: options.headers ?? {},
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          body += chunk;
        });
        response.on('end', () => {
          resolve({ status: response.statusCode ?? 0, body, headers: response.headers });
        });
      },
    );
    outgoing.on('error', reject);
    outgoing.end();
  });
}
