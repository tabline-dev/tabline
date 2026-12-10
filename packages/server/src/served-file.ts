import { createReadStream } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import type { ServedFile } from './routes.ts';

export async function streamServedFile(
  response: ServerResponse,
  status: number,
  file: ServedFile,
): Promise<void> {
  response.writeHead(status, { ...file.headers, 'content-length': String(file.size) });
  if (file.size === 0) {
    response.end();
    return;
  }
  await pipeline(createReadStream(file.path, { end: file.size - 1 }), response);
}
