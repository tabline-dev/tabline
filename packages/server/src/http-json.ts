import type { IncomingMessage, ServerResponse } from 'node:http';

export type JsonObject = Readonly<Record<string, unknown>>;

export class HttpError extends Error {
  readonly status: number;
  readonly reason: string | null;

  constructor(status: number, message: string, reason: string | null = null) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.reason = reason;
  }
}

const bodyLimit = 1_000_000;

export async function readJsonObject(request: IncomingMessage): Promise<JsonObject> {
  const raw = await readBody(request);
  if (raw.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON');
  }
  if (!isJsonObject(parsed)) throw new HttpError(400, 'Request body must be a JSON object');
  return parsed;
}

const tooLarge = (): HttpError => new HttpError(413, 'Request body is too large');

async function readBody(request: IncomingMessage): Promise<string> {
  return (await readRawBody(request, bodyLimit)).toString('utf8');
}

export function readRawBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  const declared = Number(request.headers['content-length']);
  if (declared > limit) return Promise.reject(tooLarge());
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let received = 0;
    let refused = false;
    request.on('data', (chunk: Buffer) => {
      if (refused) return;
      received += chunk.length;
      if (received > limit) {
        refused = true;
        chunks.length = 0;
        reject(tooLarge());
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (!refused) resolve(Buffer.concat(chunks));
    });
    request.on('error', reject);
  });
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

export function sendFile(
  response: ServerResponse,
  status: number,
  file: { readonly contentType: string; readonly data: Buffer },
): void {
  response.writeHead(status, { 'content-type': file.contentType, 'cache-control': 'no-store' });
  response.end(file.data);
}

export function sendText(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  response.end(body);
}
