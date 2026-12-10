import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { onTestFinished } from 'vitest';

export interface BotApiCall {
  readonly token: string;
  readonly method: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly document: { readonly name: string; readonly content: string } | null;
}

export interface FakeBotApi {
  readonly url: string;
  readonly calls: BotApiCall[];
}

export type BotApiAnswer = (method: string) => { readonly status: number; readonly body: unknown };

const answersOk: BotApiAnswer = () => ({ status: 200, body: { ok: true, result: {} } });

export async function startFakeBotApi(answer: BotApiAnswer = answersOk): Promise<FakeBotApi> {
  const calls: BotApiCall[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      void callOf(
        request.url ?? '',
        request.headers['content-type'] ?? '',
        Buffer.concat(chunks),
      ).then((call) => {
        calls.push(call);
        const { status, body } = answer(call.method);
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(body));
      });
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  onTestFinished(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      }),
  );
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${String(port)}`, calls };
}

async function callOf(url: string, contentType: string, body: Buffer): Promise<BotApiCall> {
  const [, token = '', method = ''] = /^\/bot([^/]+)\/([A-Za-z]+)$/.exec(url) ?? [];
  const request = new Request('http://bot.api/', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body,
  });
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const form = await request.formData();
  const fields: Record<string, string> = {};
  let document: BotApiCall['document'] = null;
  for (const [key, value] of form) {
    if (typeof value === 'string') fields[key] = value;
    else document = { name: value.name, content: await value.text() };
  }
  return { token, method, fields, document };
}
