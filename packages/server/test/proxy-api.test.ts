import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { recordSession } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { tmuxAvailable } from '../src/tmux.ts';
import { startTestServer, type TestServerOptions } from './harness.ts';
import { claudeEntry, testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const sessionProxyPath = `/api/sessions/${sessionId}/proxy`;
const claudePid = 4242;

async function boardWithSession(env?: NodeJS.ProcessEnv, options: TestServerOptions = {}) {
  const folder = tempFolder('trk-proxy-api-');
  const server = await startTestServer(env === undefined ? options : { ...options, env });
  const project = await server.api('POST', '/api/projects', { path: folder });
  const projectId = (project.body as { id: number }).id;
  const card = await server.api('POST', '/api/cards', { projectId, title: 'Fix login' });
  const cardId = (card.body as { card: { id: number } }).card.id;
  recordSession(server.seed, {
    id: sessionId,
    projectId,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: cardId,
    claudePid,
  });
  return { server, folder, cardId };
}

describe('the board default proxy', () => {
  it('has none until one is saved, and shows it without its password', async () => {
    const { server } = await boardWithSession();
    expect(await server.api('GET', '/api/proxy')).toEqual({ status: 200, body: { proxy: null } });
    const saved = await server.api('PUT', '/api/proxy', {
      url: 'http://ada:secret@proxy.lan:3128',
      noProxy: 'localhost, 127.0.0.1',
    });
    const shown = {
      proxy: {
        url: 'http://ada@proxy.lan:3128',
        noProxy: 'localhost,127.0.0.1',
        hasPassword: true,
      },
    };
    expect(saved).toEqual({ status: 200, body: shown });
    expect(await server.api('GET', '/api/proxy')).toEqual({ status: 200, body: shown });
    expect(JSON.stringify(saved.body)).not.toContain('secret');
  });

  it('keeps the stored password when saved again without one', async () => {
    const { server } = await boardWithSession();
    await server.api('PUT', '/api/proxy', { url: 'http://ada:secret@proxy.lan:3128' });
    await server.api('PUT', '/api/proxy', {
      url: 'http://ada@proxy.lan:8080',
      keepPassword: true,
    });
    expect((await server.api('GET', '/api/proxy')).body).toEqual({
      proxy: { url: 'http://ada@proxy.lan:8080', noProxy: '', hasPassword: true },
    });
    await server.api('PUT', '/api/proxy', { url: 'http://ada@proxy.lan:8080' });
    expect((await server.api('GET', '/api/proxy')).body).toEqual({
      proxy: { url: 'http://ada@proxy.lan:8080', noProxy: '', hasPassword: false },
    });
  });

  it('refuses a SOCKS proxy and keeps the saved one', async () => {
    const { server } = await boardWithSession();
    await server.api('PUT', '/api/proxy', { url: 'http://proxy.lan:3128' });
    expect(await server.api('PUT', '/api/proxy', { url: 'socks5://proxy.lan:1080' })).toEqual({
      status: 400,
      body: { error: 'SOCKS proxies are not supported by Claude Code, use an HTTP proxy' },
    });
    expect((await server.api('GET', '/api/proxy')).body).toMatchObject({
      proxy: { url: 'http://proxy.lan:3128' },
    });
  });

  it('forgets the proxy when cleared', async () => {
    const { server } = await boardWithSession();
    await server.api('PUT', '/api/proxy', { url: 'http://proxy.lan:3128' });
    expect(await server.api('DELETE', '/api/proxy')).toEqual({
      status: 200,
      body: { proxy: null },
    });
    expect((await server.api('GET', '/api/proxy')).body).toEqual({ proxy: null });
  });
});

describe('the proxy of a session', () => {
  it('follows the board default and shows it', async () => {
    const { server } = await boardWithSession();
    await server.api('PUT', '/api/proxy', { url: 'http://proxy.lan:3128' });
    expect(await server.api('GET', sessionProxyPath)).toEqual({
      status: 200,
      body: {
        kind: 'board-default',
        custom: null,
        boardDefault: { url: 'http://proxy.lan:3128', noProxy: '', hasPassword: false },
        running: false,
      },
    });
  });

  it('stores Off or its own proxy without showing the password', async () => {
    const { server } = await boardWithSession();
    expect(await server.api('PUT', sessionProxyPath, { kind: 'off' })).toMatchObject({
      status: 200,
      body: { kind: 'off', custom: null },
    });
    const custom = await server.api('PUT', sessionProxyPath, {
      kind: 'custom',
      url: 'https://ada:secret@other.lan:8443',
      noProxy: 'localhost',
    });
    expect(custom).toMatchObject({
      status: 200,
      body: {
        kind: 'custom',
        custom: { url: 'https://ada@other.lan:8443', noProxy: 'localhost', hasPassword: true },
        boardDefault: null,
      },
    });
    expect(JSON.stringify(custom.body)).not.toContain('secret');
    expect(
      (
        await server.api('PUT', sessionProxyPath, {
          kind: 'custom',
          url: 'https://ada@other.lan:8443',
          keepPassword: true,
        })
      ).body,
    ).toMatchObject({ custom: { hasPassword: true } });
    expect(
      (await server.api('PUT', sessionProxyPath, { kind: 'board-default' })).body,
    ).toMatchObject({ kind: 'board-default', custom: null });
  });

  it.each([
    ['an unknown kind', { kind: 'system' }, 'kind must be board-default, off or custom'],
    [
      'a SOCKS proxy',
      { kind: 'custom', url: 'socks5h://proxy.lan:1080' },
      'SOCKS proxies are not supported by Claude Code, use an HTTP proxy',
    ],
  ])('refuses %s and keeps the stored choice', async (_name, body, error) => {
    const { server } = await boardWithSession();
    await server.api('PUT', sessionProxyPath, { kind: 'off' });
    expect(await server.api('PUT', sessionProxyPath, body)).toEqual({
      status: 400,
      body: { error },
    });
    expect((await server.api('GET', sessionProxyPath)).body).toMatchObject({ kind: 'off' });
  });

  it('answers 404 for a session the tracker does not know', async () => {
    const server = await startTestServer();
    expect((await server.api('GET', sessionProxyPath)).status).toBe(404);
    expect((await server.api('PUT', sessionProxyPath, { kind: 'off' })).status).toBe(404);
  });
});

describe.skipIf(!tmuxAvailable())('launching sessions through the proxy', () => {
  function claudeRecordingProxy() {
    const seen = join(tempFolder('trk-seen-'), 'seen');
    const claude = fakeClaude(
      `printf '%s\\n%s\\n%s\\n' "\${HTTPS_PROXY-unset}" "\${NO_PROXY-unset}" "$*" > "${seen}.part"; mv "${seen}.part" "${seen}"; sleep 30`,
    );
    const { env } = privateTmux({
      TRK_CLAUDE: claude,
      HTTPS_PROXY: undefined,
      HTTP_PROXY: undefined,
      https_proxy: undefined,
      http_proxy: undefined,
      NO_PROXY: undefined,
      no_proxy: undefined,
    });
    const launchSeen = async () => {
      await waitFor(() => existsSync(seen));
      const [proxy = '', noProxy = '', args = ''] = readFileSync(seen, 'utf8').split('\n');
      return { proxy, noProxy, args };
    };
    return { env, launchSeen };
  }

  it('starts a new session through the board default proxy', async () => {
    const { env, launchSeen } = claudeRecordingProxy();
    const { server, cardId } = await boardWithSession(env);
    await server.api('PUT', '/api/proxy', {
      url: 'http://ada:secret@proxy.lan:3128',
      noProxy: 'localhost',
    });
    expect((await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {})).status).toBe(
      201,
    );
    expect(await launchSeen()).toEqual({
      proxy: 'http://ada:secret@proxy.lan:3128',
      noProxy: 'localhost',
      args: '',
    });
  });

  it('resumes a session with its own proxy over the board default', async () => {
    const { env, launchSeen } = claudeRecordingProxy();
    const { server, cardId } = await boardWithSession(env, {
      claudeProcesses: testProcesses(),
    });
    await server.api('PUT', '/api/proxy', { url: 'http://proxy.lan:3128' });
    await server.api('PUT', sessionProxyPath, { kind: 'custom', url: 'http://other.lan:8080' });
    const response = await server.api('POST', `/api/cards/${String(cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.status).toBe(201);
    expect(await launchSeen()).toEqual({
      proxy: 'http://other.lan:8080',
      noProxy: 'unset',
      args: `--resume ${sessionId}`,
    });
  });

  it('says a running session needs a restart and restarts it with the new proxy', async () => {
    const { env, launchSeen } = claudeRecordingProxy();
    const processes = testProcesses({ fixed: new Map([[claudePid, claudeEntry('--resume')]]) });
    const { server } = await boardWithSession(env, { claudeProcesses: processes });
    const saved = await server.api('PUT', sessionProxyPath, { kind: 'off' });
    expect(saved.body).toMatchObject({ kind: 'off', running: true });
    const restarted = await server.api('POST', `${sessionProxyPath}/restart`, {});
    expect(restarted).toMatchObject({ status: 201, body: { sessionId } });
    expect(processes.terminated).toEqual([claudePid]);
    expect(await launchSeen()).toEqual({
      proxy: '',
      noProxy: 'unset',
      args: `--resume ${sessionId}`,
    });
  });

  it('refuses to restart a running session whose flags it cannot read and leaves it running', async () => {
    const { env } = claudeRecordingProxy();
    const processes = testProcesses({
      fixed: new Map([[claudePid, claudeEntry('--resume')]]),
      splitsArguments: true,
    });
    const { server } = await boardWithSession(env, { claudeProcesses: processes });
    const restarted = await server.api('POST', `${sessionProxyPath}/restart`, {});
    expect(restarted).toEqual({
      status: 409,
      body: {
        error:
          'The board cannot tell how this session was started, so it cannot restart it with the new proxy',
      },
    });
    expect(processes.terminated).toEqual([]);
  });
});
