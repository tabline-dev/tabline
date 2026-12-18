import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { recordSession, setSessionIcon } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { sessionIconSizeLimit, unusedSessionIconLimit } from '../src/session-icon-api.ts';
import { startTestServer, type TestServer } from './harness.ts';

const photo = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('the rest of a square photo'),
]);
const photoHash = createHash('sha256').update(photo).digest('hex');

function photoNumbered(n: number): Buffer {
  return Buffer.concat([photo.subarray(0, 8), Buffer.from(`photo number ${String(n)}`)]);
}

function hashOf(image: Buffer): string {
  return createHash('sha256').update(image).digest('hex');
}

function ageIcon(board: TestServer, image: Buffer, hours: number): void {
  const at = new Date(Date.now() - hours * 60 * 60 * 1000);
  utimesSync(join(board.home, 'session-icons', `${hashOf(image)}.png`), at, at);
}

function sessionWithIcon(board: TestServer, image: Buffer): void {
  const sessionId = '77777777-7777-4777-8777-777777777777';
  recordSession(board.seed, {
    id: sessionId,
    projectId: 1,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  setSessionIcon(board.seed, sessionId, `image:${hashOf(image)}`);
}

function uploadIcon(board: TestServer, body: Buffer, contentType = 'image/png'): Promise<Response> {
  return fetch(`${board.url}/api/session-icons`, {
    method: 'POST',
    headers: { authorization: `Bearer ${board.token}`, 'content-type': contentType },
    body,
  });
}

function loadIcon(board: TestServer, name: string, token: string | null = board.token) {
  return fetch(`${board.url}/api/session-icons/${name}`, {
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
  });
}

describe('POST /api/session-icons', () => {
  it('stores the photo under the SHA-256 of its content and answers the icon that names it', async () => {
    const board = await startTestServer();
    const response = await uploadIcon(board, photo);
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ icon: `image:${photoHash}` });
    const stored = join(board.home, 'session-icons', `${photoHash}.png`);
    expect(readFileSync(stored)).toEqual(photo);
    expect(statSync(stored).mode & 0o777).toBe(0o600);
  });

  it('keeps one file when the same photo is uploaded twice', async () => {
    const board = await startTestServer();
    await uploadIcon(board, photo);
    const again = await uploadIcon(board, photo);
    expect(again.status).toBe(201);
    expect(await again.json()).toEqual({ icon: `image:${photoHash}` });
    expect(readdirSync(join(board.home, 'session-icons'))).toEqual([`${photoHash}.png`]);
  });

  it('removes a photo no session uses once it is an hour old, when another photo arrives', async () => {
    const board = await startTestServer();
    await uploadIcon(board, photoNumbered(1));
    ageIcon(board, photoNumbered(1), 2);
    expect((await uploadIcon(board, photoNumbered(2))).status).toBe(201);
    expect(readdirSync(join(board.home, 'session-icons'))).toEqual([
      `${hashOf(photoNumbered(2))}.png`,
    ]);
  });

  it('keeps an old photo that a session shows', async () => {
    const board = await startTestServer();
    await board.api('POST', '/api/projects', { path: '/work/app' });
    await uploadIcon(board, photoNumbered(1));
    sessionWithIcon(board, photoNumbered(1));
    ageIcon(board, photoNumbered(1), 2);
    await uploadIcon(board, photoNumbered(2));
    expect(readdirSync(join(board.home, 'session-icons')).sort()).toEqual(
      [`${hashOf(photoNumbered(1))}.png`, `${hashOf(photoNumbered(2))}.png`].sort(),
    );
  });

  it(`refuses a new photo while ${String(unusedSessionIconLimit)} recent photos wait for a session`, async () => {
    const board = await startTestServer();
    for (let n = 0; n < unusedSessionIconLimit; n += 1) {
      expect((await uploadIcon(board, photoNumbered(n))).status).toBe(201);
    }
    const refused = await uploadIcon(board, photoNumbered(unusedSessionIconLimit));
    expect(refused.status).toBe(429);
    expect(readdirSync(join(board.home, 'session-icons'))).toHaveLength(unusedSessionIconLimit);
    expect((await uploadIcon(board, photoNumbered(0))).status).toBe(201);
  });

  it('refuses a body that is not a PNG and stores nothing', async () => {
    const board = await startTestServer();
    const response = await uploadIcon(board, Buffer.from('GIF89a not a png'));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'A session photo must be a PNG image' });
    expect(existsSync(join(board.home, 'session-icons'))).toBe(false);
  });

  it('refuses a photo sent as another content type', async () => {
    const board = await startTestServer();
    const response = await uploadIcon(board, photo, 'application/octet-stream');
    expect(response.status).toBe(415);
  });

  it(`refuses a photo larger than ${String(sessionIconSizeLimit / 1024)} KB`, async () => {
    const board = await startTestServer();
    const large = Buffer.concat([photo, Buffer.alloc(sessionIconSizeLimit)]);
    const response = await uploadIcon(board, large);
    expect(response.status).toBe(413);
    expect(existsSync(join(board.home, 'session-icons'))).toBe(false);
  });

  it('refuses a request without the board token', async () => {
    const board = await startTestServer();
    const response = await fetch(`${board.url}/api/session-icons`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: photo,
    });
    expect(response.status).toBe(401);
  });
});

describe('GET /api/session-icons/:hash.png', () => {
  it('serves the stored photo as a PNG that never changes', async () => {
    const board = await startTestServer();
    await uploadIcon(board, photo);
    const response = await loadIcon(board, `${photoHash}.png`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(photo);
  });

  it('answers 404 for a photo that was never uploaded', async () => {
    const board = await startTestServer();
    expect((await loadIcon(board, `${'b'.repeat(64)}.png`)).status).toBe(404);
  });

  it.each([
    ['a name that is not a hash', 'photo.png'],
    ['a hash in upper case', `${photoHash.toUpperCase()}.png`],
    ['a path that climbs out of the folder', '..%2F..%2Fboard.db'],
  ])('answers 404 for %s', async (_name, name) => {
    const board = await startTestServer();
    await uploadIcon(board, photo);
    expect((await loadIcon(board, name)).status).toBe(404);
  });

  it('refuses a request without the board token', async () => {
    const board = await startTestServer();
    await uploadIcon(board, photo);
    expect((await loadIcon(board, `${photoHash}.png`, null)).status).toBe(401);
  });
});

describe('a session with a photo icon', () => {
  it('takes the uploaded photo through the session icon route', async () => {
    const board = await startTestServer();
    const { icon } = (await (await uploadIcon(board, photo)).json()) as { icon: string };
    const project = await board.api('POST', '/api/projects', { path: '/work/app' });
    const projectId = (project.body as { id: number }).id;
    const sessionId = '66666666-6666-4666-8666-666666666666';
    recordSession(board.seed, {
      id: sessionId,
      projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const response = await board.api('PUT', `/api/sessions/${sessionId}/icon`, { icon });
    expect(response).toMatchObject({ status: 200, body: { id: sessionId, icon } });
  });
});
