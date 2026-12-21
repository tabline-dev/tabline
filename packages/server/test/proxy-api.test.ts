import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { recordSession } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { type Tmux, tmuxAvailable } from '../src/tmux.ts';
import { fakeAnthropic, fakeProxy, localTarget, newSeen } from './fake-proxy.ts';
import { isolatedEnv, startTestServer, type TestServerOptions } from './harness.ts';
import { claudeEntry, testProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';
import { opensslIsInstalled, selfSignedCertificate } from './test-certificate.ts';
import { fakeClaude, privateTmux, waitFor } from './tmux-harness.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const sessionProxyPath = `/api/sessions/${sessionId}/proxy`;
const claudePid = 4242;

async function boardWithSession(env?: NodeJS.ProcessEnv, options: TestServerOptions = {}) {
  const folder = tempFolder('tabline-proxy-api-');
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
    expect(await server.api('GET', '/api/proxy')).toEqual({
      status: 200,
      body: { proxy: null, staleSessions: [] },
    });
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
      staleSessions: [],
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
    expect((await server.api('GET', '/api/proxy')).body).toMatchObject({
      proxy: { url: 'http://ada@proxy.lan:8080', noProxy: '', hasPassword: true },
    });
    await server.api('PUT', '/api/proxy', { url: 'http://ada@proxy.lan:8080' });
    expect((await server.api('GET', '/api/proxy')).body).toMatchObject({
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
      body: { proxy: null, staleSessions: [] },
    });
    expect((await server.api('GET', '/api/proxy')).body).toEqual({
      proxy: null,
      staleSessions: [],
    });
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
        status: null,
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

const withoutProxyVariables = {
  HTTPS_PROXY: undefined,
  https_proxy: undefined,
  HTTP_PROXY: undefined,
  http_proxy: undefined,
};

function boardEnv(variables: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...isolatedEnv(), ...withoutProxyVariables, ...variables };
}

function runningWith(environment: readonly string[]) {
  return testProcesses({
    fixed: new Map([[claudePid, claudeEntry('--resume')]]),
    environments: new Map([[claudePid, environment]]),
  });
}

function runningInBoardPane(tmux: Tmux, options: { readonly splitsArguments?: boolean } = {}) {
  tmux.run(['new-session', '-d', '-s', 'tabline-0a1b2c3d', '--', 'sleep', '60']);
  const panePid = Number(tmux.run(['list-panes', '-a', '-F', '#{pane_pid}']).trim());
  return testProcesses({
    fixed: new Map([[claudePid, { ...claudeEntry('--resume'), parentId: panePid }]]),
    environments: new Map([[claudePid, ['PATH=/bin']]]),
    ...options,
  });
}

describe('the proxy a running session uses', () => {
  it('shows the proxy of the live process without its password when it is the saved one', async () => {
    const { server } = await boardWithSession(boardEnv(), {
      claudeProcesses: runningWith(['PATH=/bin', 'HTTPS_PROXY=http://ada:secret@proxy.lan:3128']),
    });
    const saved = await server.api('PUT', sessionProxyPath, {
      kind: 'custom',
      url: 'http://ada:secret@proxy.lan:3128',
    });
    expect(saved.body).toMatchObject({
      running: true,
      status: { effective: { url: 'http://ada@proxy.lan:3128' }, matchesSaved: true },
    });
    expect(JSON.stringify(saved.body)).not.toContain('secret');
  });

  it('says the saved choice is not in effect when the process runs without it', async () => {
    const { server } = await boardWithSession(boardEnv(), {
      claudeProcesses: runningWith(['PATH=/bin', 'HTTPS_PROXY=http://proxy.lan:3128']),
    });
    expect((await server.api('PUT', sessionProxyPath, { kind: 'off' })).body).toMatchObject({
      status: { effective: { url: 'http://proxy.lan:3128' }, matchesSaved: false },
    });
  });

  it('says no proxy is in effect when the process runs with the proxy off', async () => {
    const { server } = await boardWithSession(boardEnv(), {
      claudeProcesses: runningWith(['PATH=/bin', 'HTTPS_PROXY=', 'HTTP_PROXY=']),
    });
    expect((await server.api('PUT', sessionProxyPath, { kind: 'off' })).body).toMatchObject({
      status: { effective: null, matchesSaved: true },
    });
  });

  it('shows a proxy the session inherited from the board environment as the one in effect', async () => {
    const { server } = await boardWithSession(boardEnv({ HTTPS_PROXY: 'http://corp.lan:8080' }), {
      claudeProcesses: runningWith(['PATH=/bin', 'HTTPS_PROXY=http://corp.lan:8080']),
    });
    expect((await server.api('GET', sessionProxyPath)).body).toMatchObject({
      kind: 'board-default',
      status: { effective: { url: 'http://corp.lan:8080' }, matchesSaved: true },
    });
  });

  it('gives no status when the environment of the process cannot be read', async () => {
    const { server } = await boardWithSession(boardEnv(), { claudeProcesses: runningWith([]) });
    expect((await server.api('GET', sessionProxyPath)).body).toMatchObject({
      running: true,
      status: null,
    });
  });
});

describe('running sessions that still use an old board default', () => {
  it('lists running sessions that follow the board default and do not use it yet', async () => {
    const { server } = await boardWithSession(boardEnv(), {
      claudeProcesses: runningWith(['PATH=/bin']),
    });
    const saved = await server.api('PUT', '/api/proxy', { url: 'http://proxy.lan:3128' });
    const stale = { id: sessionId, title: 'Fix login', outsideBoard: true };
    expect(saved.body).toMatchObject({ staleSessions: [stale] });
    expect((await server.api('GET', '/api/proxy')).body).toMatchObject({
      staleSessions: [stale],
    });
    expect((await server.api('DELETE', '/api/proxy')).body).toEqual({
      proxy: null,
      staleSessions: [],
    });
  });

  it('leaves out sessions with a choice of their own and sessions already on the new default', async () => {
    const { server } = await boardWithSession(boardEnv(), {
      claudeProcesses: runningWith(['HTTPS_PROXY=http://proxy.lan:3128']),
    });
    expect(
      (await server.api('PUT', '/api/proxy', { url: 'http://proxy.lan:3128' })).body,
    ).toMatchObject({ staleSessions: [] });
    await server.api('PUT', sessionProxyPath, { kind: 'off' });
    expect(
      (await server.api('PUT', '/api/proxy', { url: 'http://other.lan:3128' })).body,
    ).toMatchObject({ staleSessions: [] });
  });

  it.skipIf(!tmuxAvailable())(
    'marks a stale session that runs in a board pane as inside the board',
    async () => {
      const { tmux, env } = privateTmux(boardEnv());
      const { server } = await boardWithSession(env, {
        claudeProcesses: runningInBoardPane(tmux),
      });
      expect(
        (await server.api('PUT', '/api/proxy', { url: 'http://proxy.lan:3128' })).body,
      ).toMatchObject({
        staleSessions: [{ id: sessionId, title: 'Fix login', outsideBoard: false }],
      });
    },
  );

  it('leaves a session started outside the board running when the stale ones are restarted', async () => {
    const { server } = await boardWithSession(boardEnv(), {
      claudeProcesses: runningWith(['PATH=/bin']),
    });
    await server.api('PUT', '/api/proxy', { url: 'http://proxy.lan:3128' });
    expect(await server.api('POST', '/api/proxy/restart-sessions', {})).toEqual({
      status: 200,
      body: { sessions: [] },
    });
  });

  it('restarts nothing when no session is stale', async () => {
    const { server } = await boardWithSession(boardEnv());
    expect(await server.api('POST', '/api/proxy/restart-sessions', {})).toEqual({
      status: 200,
      body: { sessions: [] },
    });
  });
});

describe.skipIf(!opensslIsInstalled())('checking a proxy from the board', () => {
  async function boardWithCheck() {
    const certificate = selfSignedCertificate();
    const seen = newSeen();
    const upstream = await fakeAnthropic(certificate, 403, seen);
    const proxyPort = await fakeProxy(seen, { credentials: 'ada:secret' });
    const { server } = await boardWithSession(boardEnv(), {
      proxyCheckTarget: localTarget(certificate, upstream),
    });
    return { server, proxyUrl: `http://ada@127.0.0.1:${String(proxyPort)}` };
  }

  const refused = {
    outcome: 'network-refused',
    message: 'Anthropic refuses this network (403). Use a proxy that exits in a supported country',
  };

  it('checks a typed proxy with its password', async () => {
    const { server, proxyUrl } = await boardWithCheck();
    expect(
      await server.api('POST', '/api/proxy/check', {
        url: proxyUrl.replace('ada@', 'ada:secret@'),
      }),
    ).toEqual({ status: 200, body: refused });
  });

  it('checks the board default with its stored password', async () => {
    const { server, proxyUrl } = await boardWithCheck();
    await server.api('PUT', '/api/proxy', { url: proxyUrl.replace('ada@', 'ada:secret@') });
    expect(
      await server.api('POST', '/api/proxy/check', { url: proxyUrl, keepPassword: true }),
    ).toEqual({ status: 200, body: refused });
  });

  it('checks the proxy of a session with the password the session stored', async () => {
    const { server, proxyUrl } = await boardWithCheck();
    await server.api('PUT', sessionProxyPath, {
      kind: 'custom',
      url: proxyUrl.replace('ada@', 'ada:secret@'),
    });
    expect(
      await server.api('POST', '/api/proxy/check', {
        url: proxyUrl,
        keepPassword: true,
        sessionId,
      }),
    ).toEqual({ status: 200, body: refused });
    expect(
      (await server.api('POST', '/api/proxy/check', { url: proxyUrl, keepPassword: true })).body,
    ).toEqual({ outcome: 'needs-credentials', message: 'Proxy needs a user name and password' });
  });

  it('refuses to check a proxy the board would not save', async () => {
    const { server } = await boardWithCheck();
    expect(
      await server.api('POST', '/api/proxy/check', { url: 'socks5://proxy.lan:1080' }),
    ).toEqual({
      status: 400,
      body: { error: 'SOCKS proxies are not supported by Claude Code, use an HTTP proxy' },
    });
  });
});

describe.skipIf(!tmuxAvailable())('launching sessions through the proxy', () => {
  function claudeRecordingProxy() {
    const seen = join(tempFolder('tabline-seen-'), 'seen');
    const claude = fakeClaude(
      `printf '%s\\n%s\\n%s\\n' "\${HTTPS_PROXY-unset}" "\${NO_PROXY-unset}" "$*" > "${seen}.part"; mv "${seen}.part" "${seen}"; sleep 30`,
    );
    const { env, tmux } = privateTmux({
      TABLINE_CLAUDE: claude,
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
    return { env, tmux, launchSeen };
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
      noProxy: '',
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

  it('restarts the running sessions that still use the old board default', async () => {
    const { env, tmux, launchSeen } = claudeRecordingProxy();
    const processes = runningInBoardPane(tmux);
    const { server } = await boardWithSession(env, { claudeProcesses: processes });
    await server.api('PUT', '/api/proxy', { url: 'http://proxy.lan:3128' });
    expect(await server.api('POST', '/api/proxy/restart-sessions', {})).toEqual({
      status: 200,
      body: { sessions: [{ id: sessionId, title: 'Fix login', error: null }] },
    });
    expect(processes.terminated).toEqual([claudePid]);
    expect(await launchSeen()).toEqual({
      proxy: 'http://proxy.lan:3128',
      noProxy: '',
      args: `--resume ${sessionId}`,
    });
  });

  it('reports a session it cannot restart and leaves it running', async () => {
    const { env, tmux } = claudeRecordingProxy();
    const processes = runningInBoardPane(tmux, { splitsArguments: true });
    const { server } = await boardWithSession(env, { claudeProcesses: processes });
    await server.api('PUT', '/api/proxy', { url: 'http://ada:s3cret@proxy.lan:3128' });
    const restarted = await server.api('POST', '/api/proxy/restart-sessions', {});
    expect(JSON.stringify(restarted)).not.toContain('s3cret');
    expect(restarted).toEqual({
      status: 200,
      body: {
        sessions: [
          {
            id: sessionId,
            title: 'Fix login',
            error:
              'The board cannot tell how this session was started, so it cannot restart it with the new proxy',
          },
        ],
      },
    });
    expect(processes.terminated).toEqual([]);
  });
});
