import { chmodSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ensureProject, recordSession } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { isolatedEnv, startTestServer, type TestServer } from './harness.ts';
import { tempFolder } from './temp-folder.ts';

function folderIn(root: string, name: string): string {
  const folder = join(root, name);
  mkdirSync(folder, { recursive: true });
  return folder;
}

function listing(server: TestServer, path: string, includeHidden = false) {
  const hidden = includeHidden ? '&hidden=1' : '';
  return server.api('GET', `/api/folders?path=${encodeURIComponent(path)}${hidden}`);
}

async function serverWithHome(userHome: string): Promise<TestServer> {
  return startTestServer({ env: { ...isolatedEnv(), HOME: userHome } });
}

function sessionIn(server: TestServer, id: string, folder: string, lastActivityAt: string): void {
  recordSession(server.seed, {
    id,
    projectId: ensureProject(server.seed, folder).id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
    cwd: folder,
  });
  server.seed
    .prepare('UPDATE session SET last_activity_at = ? WHERE id = ?')
    .run(lastActivityAt, id);
}

describe('GET /api/folders', () => {
  it('lists the sub-folders of a folder by name, ignoring case, leaving out hidden ones', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-folders-');
    for (const name of ['beta', '.git', 'Alpha']) folderIn(root, name);
    expect((await listing(server, root)).body).toMatchObject({
      folders: [{ name: 'Alpha' }, { name: 'beta' }],
    });
  });

  it('lists hidden folders too when asked, marking them', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-folders-');
    for (const name of ['beta', 'Alpha', '.git', 'gamma']) folderIn(root, name);
    writeFileSync(join(root, 'notes.txt'), '');
    const response = await listing(server, root, true);
    expect(response).toEqual({
      status: 200,
      body: {
        path: root,
        parent: join(root, '..'),
        truncated: false,
        folders: [
          { name: '.git', path: join(root, '.git'), hidden: true },
          { name: 'Alpha', path: join(root, 'Alpha'), hidden: false },
          { name: 'beta', path: join(root, 'beta'), hidden: false },
          { name: 'gamma', path: join(root, 'gamma'), hidden: false },
        ],
      },
    });
  });

  it('counts a link to a folder as a folder and leaves out a link to a file or to nothing', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-folders-');
    const target = folderIn(tempFolder('tabline-folders-target-'), 'target');
    writeFileSync(join(root, 'notes.txt'), '');
    symlinkSync(target, join(root, 'linked'));
    symlinkSync(join(root, 'notes.txt'), join(root, 'linked-file'));
    symlinkSync(join(root, 'nowhere'), join(root, 'dangling'));
    const response = await listing(server, root);
    expect(response.body).toMatchObject({
      folders: [{ name: 'linked', path: join(root, 'linked'), hidden: false }],
    });
  });

  it('expands ~ and ~/ to the home folder of the board user', async () => {
    const userHome = tempFolder('tabline-folders-home-');
    folderIn(userHome, 'code/tracker');
    const server = await serverWithHome(userHome);
    expect((await listing(server, '~')).body).toMatchObject({
      path: userHome,
      folders: [{ name: 'code' }],
    });
    expect((await listing(server, '~/code')).body).toMatchObject({
      path: join(userHome, 'code'),
      parent: userHome,
      folders: [{ name: 'tracker', path: join(userHome, 'code', 'tracker') }],
    });
  });

  it('answers the root folder with no parent', async () => {
    const server = await startTestServer();
    expect((await listing(server, '/')).body).toMatchObject({ path: '/', parent: null });
  });

  it('refuses a relative path, a missing path and a file, saying why', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-folders-');
    writeFileSync(join(root, 'notes.txt'), '');
    expect(await listing(server, 'code/tracker')).toEqual({
      status: 400,
      body: { error: 'code/tracker is not an absolute path' },
    });
    expect(await listing(server, join(root, 'missing'))).toEqual({
      status: 404,
      body: { error: `${join(root, 'missing')} does not exist` },
    });
    expect(await listing(server, join(root, 'notes.txt'))).toEqual({
      status: 400,
      body: { error: `${join(root, 'notes.txt')} is not a folder` },
    });
    expect((await server.api('GET', '/api/folders')).status).toBe(400);
  });

  it.skipIf(process.getuid?.() === 0)(
    'refuses a folder the board user cannot read, saying why',
    async () => {
      const server = await startTestServer();
      const locked = folderIn(tempFolder('tabline-folders-'), 'locked');
      chmodSync(locked, 0o000);
      try {
        expect(await listing(server, locked)).toEqual({
          status: 403,
          body: { error: `${locked} cannot be read by the board's user` },
        });
      } finally {
        chmodSync(locked, 0o755);
      }
    },
  );

  it('lists at most 1000 folders and says the list was cut', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-folders-');
    for (let index = 0; index < 1001; index += 1) {
      mkdirSync(join(root, `folder-${String(index).padStart(4, '0')}`));
    }
    const body = (await listing(server, root)).body as {
      truncated: boolean;
      folders: readonly { name: string }[];
    };
    expect(body.truncated).toBe(true);
    expect(body.folders).toHaveLength(1000);
    expect(body.folders.at(-1)?.name).toBe('folder-0999');
  });

  it('does not let hidden folders take places in the first 1000 unless they are shown', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-folders-');
    for (let index = 0; index < 1000; index += 1) {
      mkdirSync(join(root, `.hidden-${String(index).padStart(4, '0')}`));
    }
    mkdirSync(join(root, 'visible'));
    expect((await listing(server, root)).body).toMatchObject({
      truncated: false,
      folders: [{ name: 'visible' }],
    });
    const withHidden = (await listing(server, root, true)).body as {
      truncated: boolean;
      folders: readonly { name: string }[];
    };
    expect(withHidden.truncated).toBe(true);
    expect(withHidden.folders.some((entry) => entry.name === 'visible')).toBe(false);
  });

  it('asks for the board token like every other API route', async () => {
    const server = await startTestServer();
    const response = await fetch(`${server.url}/api/folders?path=%2F`);
    expect(response.status).toBe(401);
  });
});

describe('GET /api/recent-folders', () => {
  it('lists the distinct folders of known sessions, most recently active first', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-recent-');
    const alpha = folderIn(root, 'alpha');
    const beta = folderIn(root, 'beta');
    const gamma = folderIn(root, 'gamma');
    sessionIn(server, 'one', alpha, '2026-12-01T10:00:00.000Z');
    sessionIn(server, 'two', beta, '2026-12-03T10:00:00.000Z');
    sessionIn(server, 'three', alpha, '2026-12-04T10:00:00.000Z');
    sessionIn(server, 'four', gamma, '2026-12-02T10:00:00.000Z');
    expect(await server.api('GET', '/api/recent-folders')).toEqual({
      status: 200,
      body: [alpha, beta, gamma],
    });
  });

  it('answers at most 50 recent folders', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-recent-');
    for (let index = 0; index < 55; index += 1) {
      const folder = folderIn(root, `project-${String(index)}`);
      sessionIn(
        server,
        `session-${String(index)}`,
        folder,
        `2026-12-01T10:00:${String(index).padStart(2, '0')}.000Z`,
      );
    }
    const body = (await server.api('GET', '/api/recent-folders')).body as readonly string[];
    expect(body).toHaveLength(50);
    expect(body[0]).toBe(join(root, 'project-54'));
  });

  it('leaves out folders that are gone from disk', async () => {
    const server = await startTestServer();
    const root = tempFolder('tabline-recent-');
    const kept = folderIn(root, 'kept');
    sessionIn(server, 'kept', kept, '2026-12-01T10:00:00.000Z');
    sessionIn(server, 'gone', join(root, 'gone'), '2026-12-02T10:00:00.000Z');
    expect((await server.api('GET', '/api/recent-folders')).body).toEqual([kept]);
  });
});

describe('POST /api/folders', () => {
  it('creates a folder, with the ones above it, and lists it', async () => {
    const home = tempFolder('tabline-home-');
    const server = await serverWithHome(home);
    const response = await server.api('POST', '/api/folders', { path: '~/code/app' });
    expect(response).toMatchObject({
      status: 201,
      body: { path: join(home, 'code', 'app'), folders: [] },
    });
    expect(existsSync(join(home, 'code', 'app'))).toBe(true);
  });

  it('refuses a path that is already taken and one that is not absolute', async () => {
    const root = tempFolder('tabline-folders-');
    const server = await startTestServer();
    expect((await server.api('POST', '/api/folders', { path: root })).status).toBe(409);
    expect((await server.api('POST', '/api/folders', { path: 'app' })).status).toBe(400);
  });

  it('says so when a file is in the way', async () => {
    const root = tempFolder('tabline-folders-');
    writeFileSync(join(root, 'notes'), '');
    const server = await startTestServer();
    const response = await server.api('POST', '/api/folders', { path: join(root, 'notes', 'in') });
    expect(response).toMatchObject({
      status: 400,
      body: { error: `${join(root, 'notes', 'in')} could not be created` },
    });
  });
});
