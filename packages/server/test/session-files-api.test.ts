import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  attachSessionToCard,
  createCard,
  ensureProject,
  offerSessionFile,
  recordSession,
  recordSessionFileChange,
} from '@tracker/core';
import type { CardFileEntry, DevicePermissions, SessionFileEntry } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import type { DesktopOpening } from '../src/desktop-files.ts';
import { rawRequest, startTestServer, type TestServer } from './harness.ts';
import { boardBehindRelay, claim, pairDevice, remoteFetch } from './paired-device-harness.ts';
import { tempFolder } from './temp-folder.ts';

const sessionId = '11111111-1111-4111-8111-111111111111';
const otherSessionId = '22222222-2222-4222-8222-222222222222';
const thirdSessionId = '33333333-3333-4333-8333-333333333333';

function seedSession(db: DatabaseSync, id: string, folder: string): void {
  recordSession(db, {
    id,
    projectId: ensureProject(db, folder).id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
    cwd: folder,
  });
}

function written(db: DatabaseSync, path: string, content: string, id = sessionId): number {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
  const file = recordSessionFileChange(db, id, path);
  if (file === null) throw new TypeError('The session was not seeded');
  return file.id;
}

function backdate(db: DatabaseSync, fileId: number, at: string): void {
  db.prepare('UPDATE session_file SET last_changed_at = ? WHERE id = ?').run(at, fileId);
}

async function boardWithSession(): Promise<{ board: TestServer; folder: string }> {
  const board = await startTestServer();
  const folder = tempFolder('tabline-files-');
  seedSession(board.seed, sessionId, folder);
  return { board, folder };
}

function download(board: TestServer, fileId: number | string) {
  return rawRequest(board.url, {
    path: `/api/files/${String(fileId)}/download`,
    headers: { authorization: `Bearer ${board.token}` },
  });
}

describe('listing the files of a session', () => {
  it('names each file, its folder inside the session folder, its size and the newest change first', async () => {
    const { board, folder } = await boardWithSession();
    const older = written(board.seed, join(folder, 'docs', 'plan.md'), 'plan');
    backdate(board.seed, older, '2026-01-01T00:00:00.000Z');
    const newer = written(board.seed, join(folder, 'report.pdf'), 'report!');
    const { status, body } = await board.api('GET', `/api/sessions/${sessionId}/files`);
    expect(status).toBe(200);
    expect(body).toEqual([
      expect.objectContaining({
        id: newer,
        name: 'report.pdf',
        dir: '',
        size: 7,
        exists: true,
        offered: false,
        title: null,
      }),
      expect.objectContaining({ id: older, name: 'plan.md', dir: 'docs', size: 4, exists: true }),
    ]);
    expect((body as SessionFileEntry[])[1]?.lastChangedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('shows the whole folder of a file outside the session folder and marks an offered file', async () => {
    const { board } = await boardWithSession();
    const elsewhere = tempFolder('tabline-elsewhere-');
    writeFileSync(join(elsewhere, 'data.csv'), 'a,b');
    offerSessionFile(board.seed, sessionId, join(elsewhere, 'data.csv'), 'Sales data');
    const { body } = await board.api('GET', `/api/sessions/${sessionId}/files`);
    expect(body).toEqual([
      expect.objectContaining({
        name: 'data.csv',
        dir: elsewhere,
        path: join(elsewhere, 'data.csv'),
        offered: true,
        title: 'Sales data',
      }),
    ]);
  });

  it('keeps a deleted file in the list, marked as gone', async () => {
    const { board, folder } = await boardWithSession();
    written(board.seed, join(folder, 'gone.txt'), 'x');
    rmSync(join(folder, 'gone.txt'));
    const { body } = await board.api('GET', `/api/sessions/${sessionId}/files`);
    expect(body).toEqual([
      expect.objectContaining({ name: 'gone.txt', exists: false, size: null }),
    ]);
  });

  it('answers not found for an unknown session', async () => {
    const { board } = await boardWithSession();
    const { status } = await board.api('GET', `/api/sessions/${otherSessionId}/files`);
    expect(status).toBe(404);
  });
});

function cardWithSessions(db: DatabaseSync, folder: string, sessionIds: readonly string[]): number {
  const card = createCard(db, {
    projectId: ensureProject(db, folder).id,
    title: 'Report',
    createdBy: 'user',
  });
  for (const id of sessionIds) {
    seedSession(db, id, folder);
    attachSessionToCard(db, id, card.id);
  }
  return card.id;
}

describe('listing the files of a card', () => {
  it('lists the files of every session of the card, newest change first, with their session', async () => {
    const board = await startTestServer();
    const folder = tempFolder('tabline-files-');
    const cardId = cardWithSessions(board.seed, folder, [sessionId, otherSessionId]);
    board.seed.prepare('UPDATE session SET title = ? WHERE id = ?').run('First go', sessionId);
    const oldest = written(board.seed, join(folder, 'a.txt'), 'a', sessionId);
    backdate(board.seed, oldest, '2026-01-01T00:00:00.000Z');
    const middle = written(board.seed, join(folder, 'b.txt'), 'b', otherSessionId);
    backdate(board.seed, middle, '2026-02-01T00:00:00.000Z');
    const newest = written(board.seed, join(folder, 'docs', 'c.txt'), 'c', sessionId);
    seedSession(board.seed, thirdSessionId, folder);
    written(board.seed, join(folder, 'elsewhere.txt'), 'x', thirdSessionId);
    const { status, body } = await board.api('GET', `/api/cards/${String(cardId)}/files`);
    expect(status).toBe(200);
    expect(
      (body as CardFileEntry[]).map((file) => [
        file.id,
        file.dir,
        file.sessionId,
        file.sessionTitle,
      ]),
    ).toEqual([
      [newest, 'docs', sessionId, 'First go'],
      [middle, '', otherSessionId, null],
      [oldest, '', sessionId, 'First go'],
    ]);
  });

  it('answers an empty list for a card without sessions and not found for an unknown card', async () => {
    const board = await startTestServer();
    const cardId = cardWithSessions(board.seed, tempFolder('tabline-files-'), []);
    expect((await board.api('GET', `/api/cards/${String(cardId)}/files`)).body).toEqual([]);
    expect((await board.api('GET', '/api/cards/999/files')).status).toBe(404);
  });
});

describe('downloading a session file', () => {
  it('streams the file as an attachment under its own name', async () => {
    const { board, folder } = await boardWithSession();
    const fileId = written(board.seed, join(folder, 'report.txt'), 'quarterly numbers');
    const response = await download(board, fileId);
    expect(response.status).toBe(200);
    expect(response.body).toBe('quarterly numbers');
    expect(response.headers['content-disposition']).toBe(
      `attachment; filename="report.txt"; filename*=UTF-8''report.txt`,
    );
    expect(response.headers['content-type']).toBe('application/octet-stream');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('encodes a name outside ASCII the RFC 5987 way', async () => {
    const { board, folder } = await boardWithSession();
    const fileId = written(board.seed, join(folder, 'отчёт.txt'), 'x');
    const response = await download(board, fileId);
    expect(response.headers['content-disposition']).toBe(
      `attachment; filename="_____.txt"; filename*=UTF-8''${encodeURIComponent('отчёт.txt')}`,
    );
  });

  it('serves the file a symlink points to', async () => {
    const { board, folder } = await boardWithSession();
    writeFileSync(join(folder, 'real.txt'), 'real content');
    symlinkSync(join(folder, 'real.txt'), join(folder, 'link.txt'));
    const fileId = recordSessionFileChange(board.seed, sessionId, join(folder, 'link.txt'))?.id;
    const response = await download(board, fileId ?? 0);
    expect(response.status).toBe(200);
    expect(response.body).toBe('real content');
  });

  it('answers not found for an unknown id, a deleted file and a symlink to a folder', async () => {
    const { board, folder } = await boardWithSession();
    const deleted = written(board.seed, join(folder, 'deleted.txt'), 'x');
    rmSync(join(folder, 'deleted.txt'));
    mkdirSync(join(folder, 'sub'));
    symlinkSync(join(folder, 'sub'), join(folder, 'folder-link'));
    const toFolder = recordSessionFileChange(board.seed, sessionId, join(folder, 'folder-link'));
    const folderItself = recordSessionFileChange(board.seed, sessionId, folder);
    for (const fileId of [999, deleted, toFolder?.id ?? 0, folderItself?.id ?? 0]) {
      expect({ fileId, status: (await download(board, fileId)).status }).toEqual({
        fileId,
        status: 404,
      });
    }
  });

  it('never reads a path the request names', async () => {
    const { board } = await boardWithSession();
    for (const path of [
      '/api/files/..%2F..%2Fetc%2Fpasswd/download',
      '/api/files/%2Fetc%2Fpasswd/download',
      '/api/files/1/download/../../../etc/passwd',
      '/api/files/1/download?path=/etc/passwd',
    ]) {
      const response = await rawRequest(board.url, {
        path,
        headers: { authorization: `Bearer ${board.token}` },
      });
      expect({ path, status: response.status }).toEqual({ path, status: 404 });
      expect(response.body).not.toContain('root:');
    }
  });

  it('refuses a download without the board token', async () => {
    const { board, folder } = await boardWithSession();
    const fileId = written(board.seed, join(folder, 'secret.txt'), 'secret');
    const response = await rawRequest(board.url, { path: `/api/files/${String(fileId)}/download` });
    expect(response.status).toBe(401);
  });
});

describe('session files and a paired device', () => {
  const ownOnly: DevicePermissions = {
    access: 'limited',
    sees: 'selected',
    selectedSessionIds: [sessionId],
    canCreateSessions: false,
    allowedFolders: [],
    sessionLimit: null,
  };

  it('lists and downloads the files of a session it sees through the relay with its token', async () => {
    const paired = await boardBehindRelay();
    const folder = tempFolder('tabline-files-');
    seedSession(paired.board.seed, sessionId, folder);
    const fileId = written(paired.board.seed, join(folder, 'out.txt'), 'from the board');
    const token = await pairDevice(paired, 'Phone', { permissions: ownOnly });
    const list = await remoteFetch(paired.relay, `/api/sessions/${sessionId}/files`, token);
    expect(list.status).toBe(200);
    expect(((await list.json()) as SessionFileEntry[]).map((file) => file.id)).toEqual([fileId]);
    const response = await remoteFetch(
      paired.relay,
      `/api/files/${String(fileId)}/download`,
      token,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('from the board');
  });

  it('answers not found for the files of a session it does not see', async () => {
    const paired = await boardBehindRelay();
    const folder = tempFolder('tabline-files-');
    seedSession(paired.board.seed, sessionId, folder);
    seedSession(paired.board.seed, otherSessionId, folder);
    const hidden = written(paired.board.seed, join(folder, 'hidden.txt'), 'hidden', otherSessionId);
    const token = await pairDevice(paired, 'Phone', { permissions: ownOnly });
    const list = await remoteFetch(paired.relay, `/api/sessions/${otherSessionId}/files`, token);
    expect(list.status).toBe(404);
    const response = await remoteFetch(
      paired.relay,
      `/api/files/${String(hidden)}/download`,
      token,
    );
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain('hidden.txt');
  });

  it('lists only the files of the sessions of a card it sees', async () => {
    const paired = await boardBehindRelay();
    const folder = tempFolder('tabline-files-');
    const cardId = cardWithSessions(paired.board.seed, folder, [sessionId, otherSessionId]);
    const seen = written(paired.board.seed, join(folder, 'seen.txt'), 'seen', sessionId);
    written(paired.board.seed, join(folder, 'hidden.txt'), 'hidden', otherSessionId);
    const hiddenCard = cardWithSessions(paired.board.seed, folder, [thirdSessionId]);
    const token = await pairDevice(paired, 'Phone', { permissions: ownOnly });
    const list = await remoteFetch(paired.relay, `/api/cards/${String(cardId)}/files`, token);
    expect(list.status).toBe(200);
    expect(((await list.json()) as CardFileEntry[]).map((file) => file.id)).toEqual([seen]);
    const hidden = await remoteFetch(paired.relay, `/api/cards/${String(hiddenCard)}/files`, token);
    expect(hidden.status).toBe(404);
  });

  it('downloads through the relay with a ticket it took with its token', async () => {
    const paired = await boardBehindRelay();
    const folder = tempFolder('tabline-files-');
    seedSession(paired.board.seed, sessionId, folder);
    const fileId = written(paired.board.seed, join(folder, 'big.bin'), 'large artefact');
    const token = await pairDevice(paired, 'Phone', { permissions: ownOnly });
    const issued = await remoteFetch(paired.relay, `/api/files/${String(fileId)}/ticket`, token, {
      method: 'POST',
      body: '{}',
    });
    expect(issued.status).toBe(200);
    const { url } = (await issued.json()) as { url: string };
    const response = await remoteFetch(paired.relay, url, null);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('large artefact');
    expect((await remoteFetch(paired.relay, url, null)).status).toBe(404);
  });

  it('gets no ticket for a file of a session it does not see', async () => {
    const paired = await boardBehindRelay();
    const folder = tempFolder('tabline-files-');
    seedSession(paired.board.seed, sessionId, folder);
    seedSession(paired.board.seed, otherSessionId, folder);
    const hidden = written(paired.board.seed, join(folder, 'hidden.txt'), 'hidden', otherSessionId);
    const token = await pairDevice(paired, 'Phone', { permissions: ownOnly });
    const issued = await remoteFetch(paired.relay, `/api/files/${String(hidden)}/ticket`, token, {
      method: 'POST',
      body: '{}',
    });
    expect(issued.status).toBe(404);
  });

  it('refuses a device ticket once the device no longer sees the session or is unpaired', async () => {
    const paired = await boardBehindRelay();
    const folder = tempFolder('tabline-files-');
    seedSession(paired.board.seed, sessionId, folder);
    seedSession(paired.board.seed, otherSessionId, folder);
    const fileId = written(paired.board.seed, join(folder, 'out.txt'), 'out');
    const token = await pairDevice(paired, 'Phone', { permissions: ownOnly });
    const takeTicket = async () => {
      const issued = await remoteFetch(paired.relay, `/api/files/${String(fileId)}/ticket`, token, {
        method: 'POST',
        body: '{}',
      });
      return ((await issued.json()) as { url: string }).url;
    };
    const hiddenLater = await takeTicket();
    const revokedLater = await takeTicket();
    const devices = (await paired.board.api('GET', '/api/remote/devices')).body as { id: number }[];
    const deviceId = devices[0]?.id ?? 0;
    await paired.board.api('PUT', `/api/remote/devices/${String(deviceId)}/permissions`, {
      ...ownOnly,
      selectedSessionIds: [otherSessionId],
    });
    expect((await remoteFetch(paired.relay, hiddenLater, null)).status).toBe(404);
    await paired.board.api('PUT', `/api/remote/devices/${String(deviceId)}/permissions`, ownOnly);
    await paired.board.api('DELETE', `/api/remote/devices/${String(deviceId)}`);
    expect((await remoteFetch(paired.relay, revokedLater, null)).status).toBe(404);
  });

  it('refuses a device ticket taken with a token that a re-pair has since replaced', async () => {
    const paired = await boardBehindRelay();
    const folder = tempFolder('tabline-files-');
    seedSession(paired.board.seed, sessionId, folder);
    const fileId = written(paired.board.seed, join(folder, 'out.txt'), 'out');
    const token = await pairDevice(paired, 'Phone', { permissions: ownOnly });
    const issued = await remoteFetch(paired.relay, `/api/files/${String(fileId)}/ticket`, token, {
      method: 'POST',
      body: '{}',
    });
    const { url } = (await issued.json()) as { url: string };
    const devices = (await paired.board.api('GET', '/api/remote/devices')).body as { id: number }[];
    const link = await paired.board.api(
      'POST',
      `/api/remote/devices/${String(devices[0]?.id ?? 0)}/link`,
    );
    const { code } = link.body as { code: string };
    expect((await claim(paired.relay, code)).status).toBe(200);
    expect((await remoteFetch(paired.relay, url, null)).status).toBe(404);
  });

  it('keeps a device ticket and a board ticket each on its own side of the relay', async () => {
    const paired = await boardBehindRelay();
    const folder = tempFolder('tabline-files-');
    seedSession(paired.board.seed, sessionId, folder);
    const fileId = written(paired.board.seed, join(folder, 'out.txt'), 'out');
    const token = await pairDevice(paired, 'Phone', { permissions: ownOnly });
    const issued = await remoteFetch(paired.relay, `/api/files/${String(fileId)}/ticket`, token, {
      method: 'POST',
      body: '{}',
    });
    const deviceUrl = ((await issued.json()) as { url: string }).url;
    expect((await rawRequest(paired.board.url, { path: deviceUrl })).status).toBe(404);
    const boardUrl = await ticketUrl(paired.board, fileId);
    expect((await remoteFetch(paired.relay, boardUrl, null)).status).toBe(404);
  });
});

async function ticketUrl(board: TestServer, fileId: number): Promise<string> {
  const { status, body } = await board.api('POST', `/api/files/${String(fileId)}/ticket`);
  expect(status).toBe(200);
  return (body as { url: string }).url;
}

function fetchWithoutToken(board: TestServer, path: string) {
  return rawRequest(board.url, { path });
}

describe('downloading a session file with a ticket', () => {
  it('streams the file to a request that carries only the ticket', async () => {
    const { board, folder } = await boardWithSession();
    const fileId = written(board.seed, join(folder, 'report.txt'), 'quarterly numbers');
    const url = await ticketUrl(board, fileId);
    expect(url).toMatch(/^\/api\/files\/download\?ticket=[A-Za-z0-9_-]{22,}$/);
    const response = await fetchWithoutToken(board, url);
    expect(response.status).toBe(200);
    expect(response.body).toBe('quarterly numbers');
    expect(response.headers['content-disposition']).toBe(
      `attachment; filename="report.txt"; filename*=UTF-8''report.txt`,
    );
    expect(response.headers['content-length']).toBe('17');
  });

  it('serves a ticket only once', async () => {
    const { board, folder } = await boardWithSession();
    const fileId = written(board.seed, join(folder, 'once.txt'), 'once');
    const url = await ticketUrl(board, fileId);
    expect((await fetchWithoutToken(board, url)).status).toBe(200);
    const again = await fetchWithoutToken(board, url);
    expect(again.status).toBe(404);
    expect(again.body).not.toContain('once');
  });

  it('refuses a ticket after it expires', async () => {
    const board = await startTestServer({ downloadTicketLifetimeMs: 30 });
    const folder = tempFolder('tabline-files-');
    seedSession(board.seed, sessionId, folder);
    const fileId = written(board.seed, join(folder, 'late.txt'), 'late');
    const url = await ticketUrl(board, fileId);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect((await fetchWithoutToken(board, url)).status).toBe(404);
  });

  it('serves the file its ticket was issued for and nothing for a made-up or missing ticket', async () => {
    const { board, folder } = await boardWithSession();
    const first = written(board.seed, join(folder, 'first.txt'), 'first');
    const second = written(board.seed, join(folder, 'second.txt'), 'second');
    const secondUrl = await ticketUrl(board, second);
    const firstUrl = await ticketUrl(board, first);
    expect((await fetchWithoutToken(board, secondUrl)).body).toBe('second');
    expect((await fetchWithoutToken(board, firstUrl)).body).toBe('first');
    for (const path of [
      '/api/files/download?ticket=AAAAAAAAAAAAAAAAAAAAAA',
      '/api/files/download?ticket=',
      '/api/files/download',
      `/api/files/download?ticket=${String(first)}`,
    ]) {
      expect({ path, status: (await fetchWithoutToken(board, path)).status }).toEqual({
        path,
        status: 404,
      });
    }
  });

  it('answers not found when the file is gone by the time the ticket is used', async () => {
    const { board, folder } = await boardWithSession();
    const fileId = written(board.seed, join(folder, 'brief.txt'), 'brief');
    const url = await ticketUrl(board, fileId);
    rmSync(join(folder, 'brief.txt'));
    expect((await fetchWithoutToken(board, url)).status).toBe(404);
  });

  it('issues a ticket only to a signed-in requester and only for a known file', async () => {
    const { board, folder } = await boardWithSession();
    const fileId = written(board.seed, join(folder, 'secret.txt'), 'secret');
    const unsigned = await rawRequest(board.url, {
      method: 'POST',
      path: `/api/files/${String(fileId)}/ticket`,
    });
    expect(unsigned.status).toBe(401);
    expect((await board.api('POST', '/api/files/999/ticket')).status).toBe(404);
  });
});

describe('opening a file on the board machine', () => {
  async function boardWithDesktop(opening: DesktopOpening) {
    const opened: string[] = [];
    const board = await startTestServer({
      desktopFiles: {
        available: true,
        open: (path) => {
          opened.push(path);
          return Promise.resolve(opening);
        },
      },
    });
    const folder = tempFolder('tabline-files-');
    seedSession(board.seed, sessionId, folder);
    const path = join(folder, 'report.html');
    const fileId = written(board.seed, path, '<h1>Report</h1>');
    const open = () => board.api('POST', `/api/files/${String(fileId)}/open`, {});
    return { board, path, opened, open };
  }

  it('hands the file itself to the desktop and tells the board page that it can', async () => {
    const { board, path, opened, open } = await boardWithDesktop('opened');
    expect((await board.api('GET', '/api/access')).body).toMatchObject({ opensFiles: true });
    expect((await open()).status).toBe(200);
    expect(opened).toEqual([realpathSync(path)]);
  });

  it('says why a file did not open', async () => {
    expect(await (await boardWithDesktop('failed')).open()).toEqual({
      status: 409,
      body: { error: 'No program on this computer opened the file' },
    });
    expect(await (await boardWithDesktop('is-a-program')).open()).toEqual({
      status: 409,
      body: { error: 'This file would run as a program, so the board does not open it' },
    });
  });

  it('answers not found for a deleted file and opens nothing', async () => {
    const { path, opened, open } = await boardWithDesktop('opened');
    rmSync(path);
    expect((await open()).status).toBe(404);
    expect(opened).toEqual([]);
  });

  it('refuses a paired device, which is not at the board machine', async () => {
    const paired = await boardBehindRelay();
    const folder = tempFolder('tabline-files-');
    seedSession(paired.board.seed, sessionId, folder);
    const fileId = written(paired.board.seed, join(folder, 'report.html'), 'x');
    const token = await pairDevice(paired, 'Phone');
    const response = await remoteFetch(paired.relay, `/api/files/${String(fileId)}/open`, token, {
      method: 'POST',
    });
    expect(response.status).toBe(403);
  });
});
