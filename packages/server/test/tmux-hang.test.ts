import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureProject, recordSession } from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { WebSocket } from 'ws';
import { startReconciling } from '../src/reconcile.ts';
import { startTestServer } from './harness.ts';
import { openTemporaryDatabase } from './reconcile-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function hangingTmux(): { env: NodeJS.ProcessEnv; invocations: () => number } {
  const folder = tempFolder('tabline-hanging-tmux-');
  const log = join(folder, 'invocations');
  const pids = join(folder, 'pids');
  const script = join(folder, 'tmux');
  writeFileSync(
    script,
    `#!/bin/sh\n[ "$1" = "-V" ] && exit 0\necho "$$" >> "${pids}"\necho x >> "${log}"\nexec sleep 30\n`,
  );
  chmodSync(script, 0o755);
  onTestFinished(() => {
    if (!existsSync(pids)) return;
    for (const pid of readFileSync(pids, 'utf8').split('\n').filter(Boolean)) {
      spawnSync('kill', [pid]);
    }
  });
  return {
    env: { ...process.env, PATH: `${folder}:${process.env['PATH'] ?? ''}` },
    invocations: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').length - 1 : 0),
  };
}

function refusedWith(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    socket.once('unexpected-response', (_request, response) => {
      resolve(response.statusCode ?? 0);
      socket.terminate();
    });
    socket.once('open', () => {
      socket.terminate();
      reject(new Error('The upgrade was accepted'));
    });
    socket.once('error', () => undefined);
  });
}

describe('a tmux that never answers', () => {
  it('does not stop the board from answering while a session is being launched', async () => {
    const { env } = hangingTmux();
    const folder = tempFolder('tabline-hang-');
    const server = await startTestServer({ env });
    const project = await server.api('POST', '/api/projects', { path: folder });
    const projectId = (project.body as { id: number }).id;
    const card = await server.api('POST', '/api/cards', { projectId, title: 'Fix login' });
    const cardId = (card.body as { card: { id: number } }).card.id;
    const launching = server
      .api('POST', `/api/cards/${String(cardId)}/sessions`, {})
      .catch(() => undefined);
    onTestFinished(async () => {
      await server.close();
      await launching;
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const started = Date.now();
    const listing = await server.api('GET', '/api/projects');
    expect(listing.status).toBe(200);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('does not stop the board from answering while a terminal is being looked up', async () => {
    const { env } = hangingTmux();
    const server = await startTestServer({ env });
    const project = ensureProject(server.seed, '/work/app');
    recordSession(server.seed, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: 'tabline-0a1b2c3d',
      tmuxSocket: join(tmpdir(), 'no-such-socket'),
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const url = `${server.url.replace(/^http/, 'ws')}/term?session=${sessionId}&token=${server.token}`;
    const socket = new WebSocket(url);
    socket.on('error', () => undefined);
    onTestFinished(() => {
      socket.terminate();
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const started = Date.now();
    const listing = await server.api('GET', '/api/projects');
    expect(listing.status).toBe(200);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('skips a reconcile tick while the previous one is still running', async () => {
    const { env, invocations } = hangingTmux();
    const db = openTemporaryDatabase();
    const project = ensureProject(db, '/work/app');
    recordSession(db, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: '%0',
      tmuxSocket: join(tmpdir(), 'no-such-socket'),
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const stop = startReconciling(
      db,
      env,
      20,
      () => undefined,
      () => undefined,
    );
    onTestFinished(stop);
    await waitFor(() => invocations() >= 1);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(invocations()).toBe(1);
  });
});

describe('a terminal lookup that fails', () => {
  it('refuses the upgrade and logs the failure', async () => {
    const server = await startTestServer();
    const project = ensureProject(server.seed, '/work/app');
    recordSession(server.seed, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: '%0',
      tmuxSocket: join(tmpdir(), 'no-such-socket'),
      tmuxServerPid: null,
      cardIdHint: null,
    });
    server.seed.exec('PRAGMA foreign_keys = OFF; DROP TABLE session');
    const url = `${server.url.replace(/^http/, 'ws')}/term?session=${sessionId}&token=${server.token}`;
    expect(await refusedWith(url)).toBe(500);
    expect(readFileSync(join(server.home, 'errors.log'), 'utf8')).toContain('server:');
  });
});
