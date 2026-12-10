import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  ensureProject,
  offerSessionFile,
  recordSession,
  recordSessionFileChange,
} from '@tracker/core';
import type { DevicePermissions, SessionFileEntry } from '@tracker/core/types';
import { describe, expect, it } from 'vitest';
import { rawRequest, startTestServer, type TestServer } from './harness.ts';
import { boardBehindRelay, pairDevice, remoteFetch } from './paired-device-harness.ts';
import { tempFolder } from './temp-folder.ts';

const sessionId = '11111111-1111-4111-8111-111111111111';
const otherSessionId = '22222222-2222-4222-8222-222222222222';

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
  const folder = tempFolder('trk-files-');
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
    const elsewhere = tempFolder('trk-elsewhere-');
    writeFileSync(join(elsewhere, 'data.csv'), 'a,b');
    offerSessionFile(board.seed, sessionId, join(elsewhere, 'data.csv'), 'Sales data');
    const { body } = await board.api('GET', `/api/sessions/${sessionId}/files`);
    expect(body).toEqual([
      expect.objectContaining({
        name: 'data.csv',
        dir: elsewhere,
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
    const folder = tempFolder('trk-files-');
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
    const folder = tempFolder('trk-files-');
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
});
