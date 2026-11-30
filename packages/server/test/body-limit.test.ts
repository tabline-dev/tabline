import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, onTestFinished } from 'vitest';
import { HttpError, readJsonObject } from '../src/http-json.ts';

async function startReadingServer(): Promise<string> {
  const server = createServer((incoming, outgoing) => {
    readJsonObject(incoming).then(
      (parsed) => {
        outgoing.writeHead(200).end(JSON.stringify(parsed));
      },
      (error: unknown) => {
        outgoing.writeHead(error instanceof HttpError ? error.status : 500).end();
      },
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  });
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

function post(url: string, chunks: readonly string[], declareLength: boolean): Promise<number> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const outgoing = request(
      {
        host: target.hostname,
        port: target.port,
        method: 'POST',
        headers: declareLength ? { 'content-length': String(length) } : {},
      },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      },
    );
    outgoing.on('error', reject);
    for (const chunk of chunks) outgoing.write(chunk);
    outgoing.end();
  });
}

describe('reading a JSON body', () => {
  it('parses a JSON object', async () => {
    const url = await startReadingServer();
    expect(await post(url, ['{"a":1}'], true)).toBe(200);
  });

  it('answers 413 when the declared length is over the limit', async () => {
    const url = await startReadingServer();
    expect(await post(url, ['x'.repeat(1_000_001)], true)).toBe(413);
  });

  it('answers 413 when an undeclared length grows over the limit', async () => {
    const url = await startReadingServer();
    const chunks = Array.from({ length: 11 }, () => 'x'.repeat(100_000));
    expect(await post(url, chunks, false)).toBe(413);
  });

  it('answers 400 for invalid JSON', async () => {
    const url = await startReadingServer();
    expect(await post(url, ['{nope'], true)).toBe(400);
  });

  it('answers 400 for a JSON array', async () => {
    const url = await startReadingServer();
    expect(await post(url, ['[1,2]'], true)).toBe(400);
  });
});

describe('HttpError', () => {
  it('carries its class name and status', () => {
    const error = new HttpError(413, 'too large');
    expect(error.name).toBe('HttpError');
    expect(error.status).toBe(413);
  });
});
