import { spawnSync } from 'node:child_process';
import { connect } from 'node:net';
import { ensureProject, recordSession, setSessionState } from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { WebSocket } from 'ws';
import { launchSession, tmuxAvailable } from '../src/tmux.ts';
import { startTestServer, type TestServer } from './harness.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux, stopTmuxServer, waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

const withoutLocale = { LANG: undefined, LC_ALL: undefined, LC_CTYPE: undefined };

async function startWithProgram(
  script: string,
  maxTerminals?: number,
  extraEnv: NodeJS.ProcessEnv = {},
) {
  const claude = fakeClaude(script);
  const { tmux, env, socket } = privateTmux({ TABLINE_CLAUDE: claude, ...extraEnv });
  const server = await startTestServer({
    env,
    ...(maxTerminals === undefined ? {} : { maxTerminals }),
  });
  const folder = tempFolder('tabline-terminal-');
  const target = launchSession(
    tmux,
    { cwd: folder, cardId: null, resume: null, claudeArgs: [], keepExitedPane: false },
    env,
  );
  return { server, tmux, env, folder, target, socket };
}

function termUrl(server: TestServer, query: string, token: string | null = server.token): string {
  const tokenQuery = token === null ? '' : `&token=${token}`;
  return `${server.url.replace(/^http/, 'ws')}/term?${query}${tokenQuery}`;
}

function open(url: string, headers: Record<string, string> = {}): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { headers });
    onTestFinished(() => {
      socket.terminate();
    });
    socket.once('open', () => {
      resolve(socket);
    });
    socket.once('error', reject);
  });
}

function refusedWith(url: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { headers });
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

function outputOf(socket: WebSocket): () => string {
  let received = '';
  socket.on('message', (data: Buffer) => {
    received += data.toString('utf8');
  });
  return () => received;
}

function closure(socket: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve) => {
    socket.once('close', (code: number, reason: Buffer) => {
      resolve({ code, reason: reason.toString('utf8') });
    });
  });
}

function startWithCat(maxTerminals?: number) {
  return startWithProgram('exec cat', maxTerminals);
}

function neverReadingClient(url: string): { received: () => number } {
  const target = new URL(url);
  let received = 0;
  const raw = connect({ host: target.hostname, port: Number(target.port) }, () => {
    raw.write(
      `GET ${target.pathname}${target.search} HTTP/1.1\r\nHost: ${target.host}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`,
    );
    raw.pause();
  });
  raw.on('data', (chunk: Buffer) => {
    received += chunk.length;
  });
  raw.on('error', () => undefined);
  onTestFinished(() => {
    raw.destroy();
  });
  return { received: () => received };
}

function attachProcessCount(socketName: string): number {
  const listing = spawnSync('pgrep', ['-f', '--', `-L ${socketName} attach-session`], {
    encoding: 'utf8',
  });
  return listing.stdout.split('\n').filter((line) => line !== '').length;
}

describe.skipIf(!tmuxAvailable())('the /term WebSocket', () => {
  it('shows what the client types in the attached session', async () => {
    const { server, target } = await startWithCat();
    const socket = await open(termUrl(server, `target=${target}`));
    const output = outputOf(socket);
    socket.send(JSON.stringify({ type: 'input', data: 'hello\r' }));
    await waitFor(() => output().includes('hello'));
  });

  it('shows letters outside ASCII on a machine without a UTF-8 locale', async () => {
    const { server, target } = await startWithProgram(
      "printf 'Привет ✓'; exec cat",
      undefined,
      withoutLocale,
    );
    const output = outputOf(await open(termUrl(server, `target=${target}`)));
    await waitFor(() => output().includes('Привет ✓'));
  });

  it('attaches a recorded session through the socket stored with it', async () => {
    const { server, target, tmux, folder } = await startWithCat();
    const project = ensureProject(server.seed, folder);
    recordSession(server.seed, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: target,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    const socket = await open(termUrl(server, `session=${sessionId}`));
    const output = outputOf(socket);
    socket.send(JSON.stringify({ type: 'input', data: 'from-session\r' }));
    await waitFor(() => output().includes('from-session'));
  });

  it('refuses an ended session', async () => {
    const { server, target, tmux, folder } = await startWithCat();
    const project = ensureProject(server.seed, folder);
    recordSession(server.seed, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: target,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    setSessionState(server.seed, sessionId, 'ended');
    expect(await refusedWith(termUrl(server, `session=${sessionId}`))).toBe(404);
  });

  it('refuses a session recorded without a tmux socket', async () => {
    const { server, target, folder } = await startWithCat();
    const project = ensureProject(server.seed, folder);
    recordSession(server.seed, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: target,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    expect(await refusedWith(termUrl(server, `session=${sessionId}`))).toBe(404);
  });

  it('refuses a session recorded under an earlier tmux server although its pane id is live again', async () => {
    const { server, target, tmux, folder, socket } = await startWithCat();
    const paneOf = () => tmux.run(['display-message', '-p', '-t', '=other:', '#{pane_id}']).trim();
    const pane = tmux.run(['display-message', '-p', '-t', `=${target}:`, '#{pane_id}']).trim();
    const earlierPid = Number(tmux.run(['display-message', '-p', '#{pid}']).trim());
    const project = ensureProject(server.seed, folder);
    recordSession(server.seed, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: pane,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: earlierPid,
      cardIdHint: null,
    });
    stopTmuxServer(tmux, socket);
    tmux.run(['new-session', '-d', '-s', 'other', '--', 'sleep', '30']);
    expect(paneOf()).toBe(pane);
    expect(await refusedWith(termUrl(server, `session=${sessionId}`))).toBe(404);
  });

  it('attaches a session recorded under the running tmux server', async () => {
    const { server, target, tmux, folder } = await startWithCat();
    const pane = tmux.run(['display-message', '-p', '-t', `=${target}:`, '#{pane_id}']).trim();
    const project = ensureProject(server.seed, folder);
    recordSession(server.seed, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: pane,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: Number(tmux.run(['display-message', '-p', '#{pid}']).trim()),
      cardIdHint: null,
    });
    await open(termUrl(server, `session=${sessionId}`));
  });

  it('refuses an unknown session', async () => {
    const { server } = await startWithCat();
    expect(await refusedWith(termUrl(server, `session=${sessionId}`))).toBe(404);
  });

  it('resizes the tmux window when the client resizes', async () => {
    const { server, target, tmux } = await startWithCat();
    const socket = await open(termUrl(server, `target=${target}&cols=100&rows=30`));
    const widthOf = () =>
      tmux.run(['display-message', '-p', '-t', `=${target}:`, '#{window_width}']).trim();
    await waitFor(() => widthOf() === '100');
    socket.send(JSON.stringify({ type: 'resize', cols: 132, rows: 40 }));
    await waitFor(() => widthOf() === '132');
  });

  it('leaves the tmux session running when the client disconnects', async () => {
    const { server, target, tmux } = await startWithCat();
    const socket = await open(termUrl(server, `target=${target}`));
    const closed = closure(socket);
    socket.close();
    await closed;
    await waitFor(() => tmux.run(['list-clients', '-t', `=${target}`]).trim() === '');
    expect(tmux.run(['list-sessions', '-F', '#{session_name}'])).toContain(target);
  });

  it('closes the socket with session ended when the tmux session ends', async () => {
    const { server, target, tmux } = await startWithCat();
    const socket = await open(termUrl(server, `target=${target}`));
    const closed = closure(socket);
    tmux.run(['kill-session', '-t', `=${target}`]);
    expect(await closed).toEqual({ code: 1000, reason: 'session ended' });
  });

  it('refuses a target that is not live', async () => {
    const { server } = await startWithCat();
    expect(await refusedWith(termUrl(server, 'target=tabline-deadbeef'))).toBe(404);
  });

  it('refuses a malformed target without attaching any client', async () => {
    const { server, tmux } = await startWithCat();
    expect(await refusedWith(termUrl(server, `target=${encodeURIComponent(';ls')}`))).toBe(404);
    expect(await refusedWith(termUrl(server, `target=${encodeURIComponent('%1;ls')}`))).toBe(404);
    expect(tmux.run(['list-clients'])).toBe('');
  });

  it('refuses a pane id as a target because only the board names are addressable', async () => {
    const { server } = await startWithCat();
    expect(await refusedWith(termUrl(server, `target=${encodeURIComponent('%0')}`))).toBe(404);
  });

  it('refuses a size outside the allowed range', async () => {
    const { server, target } = await startWithCat();
    expect(await refusedWith(termUrl(server, `target=${target}&cols=1`))).toBe(400);
    expect(await refusedWith(termUrl(server, `target=${target}&rows=201`))).toBe(400);
  });

  it('refuses a connection without the token', async () => {
    const { server, target } = await startWithCat();
    expect(await refusedWith(termUrl(server, `target=${target}`, null))).toBe(401);
  });

  it('refuses a foreign Origin', async () => {
    const { server, target } = await startWithCat();
    const status = await refusedWith(termUrl(server, `target=${target}`), {
      origin: 'http://evil.example',
    });
    expect(status).toBe(403);
  });

  it('closes the socket with 1008 on a frame that is not JSON', async () => {
    const { server, target } = await startWithCat();
    const socket = await open(termUrl(server, `target=${target}`));
    const closed = closure(socket);
    socket.send('not json');
    expect((await closed).code).toBe(1008);
  });

  it('closes the socket with 1008 on a message of an unknown type or with a bad size', async () => {
    const { server, target } = await startWithCat();
    for (const message of [
      { type: 'run', data: 'ls' },
      { type: 'input', data: 5 },
      { type: 'resize', cols: 1, rows: 24 },
    ]) {
      const socket = await open(termUrl(server, `target=${target}`));
      const closed = closure(socket);
      socket.send(JSON.stringify(message));
      expect((await closed).code).toBe(1008);
    }
  });

  it('closes the socket with 1008 on a binary frame', async () => {
    const { server, target } = await startWithCat();
    const socket = await open(termUrl(server, `target=${target}`));
    const closed = closure(socket);
    socket.send(Buffer.from('{"type":"input","data":"x"}'));
    expect((await closed).code).toBe(1008);
  });

  it('refuses a recorded session whose target is no longer live', async () => {
    const { server, target, tmux, folder } = await startWithCat();
    const project = ensureProject(server.seed, folder);
    recordSession(server.seed, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: target,
      tmuxSocket: tmux.socketPath,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    tmux.run(['kill-session', '-t', `=${target}`]);
    expect(await refusedWith(termUrl(server, `session=${sessionId}`))).toBe(404);
  });

  it('closes a client that sends input faster than one mebibyte per second', async () => {
    const { server, target } = await startWithCat();
    const socket = await open(termUrl(server, `target=${target}`));
    const closed = closure(socket);
    const chunk = JSON.stringify({ type: 'input', data: 'x'.repeat(60_000) });
    for (let sent = 0; sent < 52; sent += 1) socket.send(chunk);
    expect(await closed).toEqual({ code: 1008, reason: 'input too fast' });
  });

  it('refuses another terminal once the limit is reached', async () => {
    const { server, target } = await startWithCat(2);
    await open(termUrl(server, `target=${target}`));
    await open(termUrl(server, `target=${target}`));
    expect(await refusedWith(termUrl(server, `target=${target}`))).toBe(503);
  });

  it('stops the attach process but keeps the tmux session when the server closes', async () => {
    const { server, target, tmux, socket: socketName } = await startWithCat();
    const socket = await open(termUrl(server, `target=${target}`));
    await waitFor(() => tmux.run(['list-clients', '-t', `=${target}`]).trim() !== '');
    const closed = closure(socket);
    await server.close();
    await closed;
    await waitFor(() => attachProcessCount(socketName) === 0);
    expect(tmux.run(['list-sessions', '-F', '#{session_name}'])).toContain(target);
  });

  it('keeps the memory used for a client that never reads bounded', async () => {
    const { server, target } = await startWithProgram(
      `exec sh -c 'while :; do printf "\\033[H"; head -c 75000 /dev/urandom | base64 -w 499 | head -n 200; done'`,
    );
    const before = process.memoryUsage().arrayBuffers;
    const client = neverReadingClient(termUrl(server, `target=${target}&cols=500&rows=200`));
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const growth = process.memoryUsage().arrayBuffers - before;
    expect(client.received()).toBe(0);
    expect(growth).toBeLessThan(8 * 1024 * 1024);
  });
});
