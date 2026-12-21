import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCard, ensureProject, listCardSummaries, recordSession } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { startTestServer, type TestServer } from './harness.ts';
import { tempFolder } from './temp-folder.ts';

interface SpaceBody {
  readonly id: number;
  readonly name: string;
  readonly folders: readonly string[];
}

function folderIn(root: string, name: string): string {
  const folder = join(root, name);
  mkdirSync(folder, { recursive: true });
  return folder;
}

async function createdSpace(
  server: TestServer,
  name: string,
  folders: readonly string[],
): Promise<SpaceBody> {
  const response = await server.api('POST', '/api/spaces', { name, folders });
  expect(response.status).toBe(201);
  return response.body as SpaceBody;
}

function cardIn(server: TestServer, path: string, title: string): void {
  createCard(server.seed, {
    projectId: ensureProject(server.seed, path).id,
    title,
    createdBy: 'user',
  });
}

describe('spaces API', () => {
  it('creates a space from existing folders and lists it', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    const work = folderIn(root, 'work');
    const space = await createdSpace(server, 'Work', [`${work}/`, root]);
    expect(space).toMatchObject({ name: 'Work', folders: [work, root] });
    const listed = await server.api('GET', '/api/spaces');
    expect(listed).toMatchObject({ status: 200, body: [{ id: space.id, name: 'Work' }] });
  });

  it('refuses a space without folders, with a relative folder, a file or a folder below a file', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    writeFileSync(join(root, 'notes.txt'), '');
    const attempts = [
      { name: 'Work', folders: [] },
      { name: 'Work', folders: ['relative/path'] },
      { name: 'Work', folders: [join(root, 'notes.txt')] },
      { name: 'Work', folders: [join(root, 'notes.txt', 'inner')] },
      { name: 'Work' },
      { name: '', folders: [root] },
    ];
    for (const body of attempts) {
      expect((await server.api('POST', '/api/spaces', body)).status).toBe(400);
    }
    expect((await server.api('GET', '/api/spaces')).body).toEqual([]);
  });

  it('refuses a second space with a name already taken', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    await createdSpace(server, 'Work', [root]);
    const response = await server.api('POST', '/api/spaces', { name: 'Work', folders: [root] });
    expect(response).toMatchObject({
      status: 409,
      body: { error: 'A space named Work already exists' },
    });
  });

  it('renames a space and replaces its folders', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    const other = folderIn(root, 'other');
    const space = await createdSpace(server, 'Work', [root]);
    const response = await server.api('PATCH', `/api/spaces/${String(space.id)}`, {
      name: 'Job',
      folders: [other, root],
    });
    expect(response).toMatchObject({
      status: 200,
      body: { id: space.id, name: 'Job', folders: [other, root] },
    });
  });

  it('adds and removes a folder while another stored folder is gone from disk', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    const gone = folderIn(root, 'gone');
    const kept = folderIn(root, 'kept');
    const added = folderIn(root, 'added');
    writeFileSync(join(root, 'notes.txt'), '');
    const space = await createdSpace(server, 'Work', [gone, kept]);
    rmSync(gone, { recursive: true });
    const path = `/api/spaces/${String(space.id)}`;
    expect(await server.api('PATCH', path, { folders: [gone, kept, added] })).toMatchObject({
      status: 200,
      body: { folders: [gone, kept, added] },
    });
    expect(await server.api('PATCH', path, { folders: [gone, added] })).toMatchObject({
      status: 200,
      body: { folders: [gone, added] },
    });
    expect(
      await server.api('PATCH', path, { folders: [gone, join(root, 'notes.txt')] }),
    ).toMatchObject({ status: 400 });
    expect(existsSync(gone)).toBe(false);
  });

  it('creates a missing folder when a space is created or edited', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    const fresh = join(root, 'fresh', 'deeper');
    const space = await createdSpace(server, 'Work', [fresh]);
    expect(space.folders).toEqual([fresh]);
    expect(existsSync(fresh)).toBe(true);
    const later = join(root, 'later');
    const edited = await server.api('PATCH', `/api/spaces/${String(space.id)}`, {
      folders: [fresh, later],
    });
    expect(edited).toMatchObject({ status: 200, body: { folders: [fresh, later] } });
    expect(existsSync(later)).toBe(true);
  });

  it('refuses a missing folder below a file with the reason', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    writeFileSync(join(root, 'notes.txt'), '');
    const response = await server.api('POST', '/api/spaces', {
      name: 'Work',
      folders: [join(root, 'notes.txt', 'inner')],
    });
    expect(response).toMatchObject({
      status: 400,
      body: {
        error: `${join(root, 'notes.txt', 'inner')} cannot be created: ${join(root, 'notes.txt')} is not a folder`,
      },
    });
  });

  it('tells whether a typed folder exists or will be created without creating it', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    const check = (path: string) =>
      server.api('GET', `/api/space-folder?path=${encodeURIComponent(path)}`);
    expect(await check(root)).toMatchObject({ status: 200, body: { path: root, exists: true } });
    expect(await check(join(root, 'new'))).toMatchObject({
      status: 200,
      body: { path: join(root, 'new'), exists: false },
    });
    expect(existsSync(join(root, 'new'))).toBe(false);
    expect((await check('relative')).status).toBe(400);
    expect((await server.api('GET', '/api/space-folder')).status).toBe(400);
  });

  it('stores a folder typed through a symlink by its real path', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    const real = folderIn(root, 'real');
    symlinkSync(real, join(root, 'link'));
    const space = await createdSpace(server, 'Work', [join(root, 'link')]);
    expect(space.folders).toEqual([real]);
  });

  it('refuses an edit that changes nothing or leaves no folder', async () => {
    const server = await startTestServer();
    const space = await createdSpace(server, 'Work', [tempFolder('tabline-space-')]);
    const path = `/api/spaces/${String(space.id)}`;
    expect((await server.api('PATCH', path, {})).status).toBe(400);
    expect((await server.api('PATCH', path, { folders: [] })).status).toBe(400);
  });

  it('deletes a space and keeps the cards in its folders', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    const space = await createdSpace(server, 'Work', [root]);
    cardIn(server, join(root, 'app'), 'Fix login');
    const path = `/api/spaces/${String(space.id)}`;
    expect(await server.api('DELETE', path)).toMatchObject({
      status: 200,
      body: { deleted: space.id },
    });
    expect((await server.api('GET', '/api/spaces')).body).toEqual([]);
    expect(listCardSummaries(server.seed)).toHaveLength(1);
    expect((await server.api('DELETE', path)).status).toBe(404);
    expect((await server.api('PATCH', path, { name: 'Again' })).status).toBe(404);
  });
});

describe('listing by space', () => {
  it('lists only the cards whose project folder is in the space', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    const work = folderIn(root, 'work');
    const space = await createdSpace(server, 'Work', [work]);
    cardIn(server, join(work, 'app'), 'Inside');
    cardIn(server, `${work}site`, 'Sibling');
    const response = await server.api('GET', `/api/cards?space=${String(space.id)}`);
    expect(
      (response.body as { card: { title: string } }[]).map((summary) => summary.card.title),
    ).toEqual(['Inside']);
    expect(((await server.api('GET', '/api/cards')).body as unknown[]).length).toBe(2);
  });

  it('lists only the live sessions whose project folder is in the space', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-space-');
    const space = await createdSpace(server, 'Work', [folderIn(root, 'work')]);
    for (const [id, path] of [
      ['inside', join(root, 'work', 'app')],
      ['outside', join(root, 'home')],
    ] as const) {
      recordSession(server.seed, {
        id,
        projectId: ensureProject(server.seed, path).id,
        tmuxTarget: null,
        tmuxSocket: null,
        tmuxServerPid: null,
        cardIdHint: null,
      });
    }
    const response = await server.api('GET', `/api/sessions?space=${String(space.id)}`);
    expect(
      (response.body as { session: { id: string } }[]).map((summary) => summary.session.id),
    ).toEqual(['inside']);
  });

  it('answers 404 for a space that does not exist and 400 for a malformed one', async () => {
    const server = await startTestServer();
    expect((await server.api('GET', '/api/cards?space=9')).status).toBe(404);
    expect((await server.api('GET', '/api/sessions?space=9')).status).toBe(404);
    expect((await server.api('GET', '/api/cards?space=abc')).status).toBe(400);
  });
});
