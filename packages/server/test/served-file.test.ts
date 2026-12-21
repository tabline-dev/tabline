import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { ServedFile } from '../src/routes.ts';
import { streamServedFile } from '../src/served-file.ts';
import { rawRequest } from './harness.ts';
import { tempFolder } from './temp-folder.ts';

async function serve(file: ServedFile): Promise<string> {
  const server = createServer((_request, response) => {
    void streamServedFile(response, 200, file);
  });
  onTestFinished(() => {
    server.close();
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

describe('streaming a served file', () => {
  it('sends no more than the size it announced when the file grew after it was measured', async () => {
    const path = join(tempFolder('tabline-served-'), 'growing.log');
    writeFileSync(path, 'first line\nsecond line\n');
    const url = await serve({ path, size: 11, headers: {} });
    const response = await rawRequest(url, { path: '/' });
    expect(response.headers['content-length']).toBe('11');
    expect(response.body).toBe('first line\n');
  });

  it('sends an empty body for a file measured empty', async () => {
    const path = join(tempFolder('tabline-served-'), 'empty-then-written.txt');
    writeFileSync(path, 'written later');
    const url = await serve({ path, size: 0, headers: {} });
    const response = await rawRequest(url, { path: '/' });
    expect(response.headers['content-length']).toBe('0');
    expect(response.body).toBe('');
  });
});
