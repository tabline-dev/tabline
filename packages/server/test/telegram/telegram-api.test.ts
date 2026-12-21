import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addTelegramBot,
  bindTelegramBot,
  ensureProject,
  errorLogPath,
  recordSession,
  telegramAccountPath,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import type { TelegramConnector } from '../../src/telegram/telegram-connection.ts';
import { startTestServer, type TestServer } from '../harness.ts';
import { tempFolder } from '../temp-folder.ts';
import { type FakeTelegram, fakeTelegram } from './fake-telegram.ts';

interface Board {
  readonly server: TestServer;
  readonly telegram: FakeTelegram;
  readonly userHome: string;
}

async function startBoard(telegram: FakeTelegram = fakeTelegram()): Promise<Board> {
  const userHome = tempFolder('tabline-user-home-');
  const server = await startTestServer({
    env: {
      HOME: userHome,
      PATH: '',
      TABLINE_TMUX_SOCKET: `tabline-test-unused-${String(process.pid)}`,
      TABLINE_CLAUDE: '/nonexistent/claude',
    },
    telegramConnector: telegram.connect,
  });
  return { server, telegram, userHome };
}

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

const signInBody = { apiId: 12345, apiHash: 'abc123hash', phone: '+15550001111' };

describe('Telegram API', () => {
  it('reports a signed-out account and the missing prerequisites', async () => {
    const { server } = await startBoard();
    expect(await server.api('GET', '/api/telegram')).toEqual({
      status: 200,
      body: {
        state: 'signed-out',
        enabled: true,
        account: null,
        prerequisites: { plugin: false, bun: false },
        viewer: 'local',
        sessionBots: [],
      },
    });
  });

  it('switches the bots off and on and refuses anything else', async () => {
    const { server } = await startBoard();
    expect(await server.api('POST', '/api/telegram', { enabled: false })).toMatchObject({
      status: 200,
      body: { state: 'signed-out', enabled: false },
    });
    expect((await server.api('GET', '/api/telegram')).body).toMatchObject({ enabled: false });
    expect((await server.api('POST', '/api/telegram', { enabled: true })).body).toMatchObject({
      enabled: true,
    });
    expect(await server.api('POST', '/api/telegram', { enabled: 'no' })).toMatchObject({
      status: 400,
    });
  });

  it('lists the bot of each session with the session title and state', async () => {
    const { server } = await startBoard();
    const projectId = ensureProject(server.seed, '/work/app').id;
    recordSession(server.seed, {
      id: sessionId,
      projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
      title: { text: 'Fix the login', kind: 'custom-title' },
    });
    const bot = addTelegramBot(server.seed, {
      telegramBotId: '7000000001',
      username: 'tabline_00000001_bot',
      token: `7000000001:${'A'.repeat(35)}`,
    });
    bindTelegramBot(server.seed, bot.telegramBotId, sessionId);
    expect((await server.api('GET', '/api/telegram')).body).toMatchObject({
      sessionBots: [
        {
          sessionId,
          sessionTitle: 'Fix the login',
          username: 'tabline_00000001_bot',
          sessionState: 'idle',
        },
      ],
    });
  });

  it('reports prerequisites found in the user home', async () => {
    const { server, userHome } = await startBoard();
    mkdirSync(join(userHome, '.claude', 'plugins'), { recursive: true });
    writeFileSync(
      join(userHome, '.claude', 'plugins', 'installed_plugins.json'),
      JSON.stringify({ version: 2, plugins: { 'telegram@claude-plugins-official': [{}] } }),
    );
    const response = await server.api('GET', '/api/telegram');
    expect(response.body).toMatchObject({ prerequisites: { plugin: true, bun: false } });
  });

  it('signs in through the code and the two-step password and then disconnects', async () => {
    const { server, telegram } = await startBoard(fakeTelegram({ password: 'pass word ' }));
    expect(await server.api('POST', '/api/telegram/sign-in', signInBody)).toMatchObject({
      status: 200,
      body: { state: 'awaiting-code', account: null },
    });
    expect(await server.api('POST', '/api/telegram/code', { code: '24680' })).toMatchObject({
      status: 200,
      body: { state: 'awaiting-password' },
    });
    expect(
      await server.api('POST', '/api/telegram/password', { password: 'pass word ' }),
    ).toMatchObject({
      status: 200,
      body: {
        state: 'signed-in',
        account: { userId: '777000123', username: 'ada', phone: '15550001111' },
      },
    });
    expect(existsSync(telegramAccountPath(server.home))).toBe(true);
    expect(await server.api('DELETE', '/api/telegram')).toMatchObject({
      status: 200,
      body: { state: 'signed-out', account: null },
    });
    expect(telegram.world.loggedOutSessions).toHaveLength(1);
    expect(existsSync(telegramAccountPath(server.home))).toBe(false);
  });

  it('answers a wrong code with 400 in plain words, without echoing the code, and lets the user retry', async () => {
    const { server } = await startBoard();
    await server.api('POST', '/api/telegram/sign-in', signInBody);
    const refused = await server.api('POST', '/api/telegram/code', { code: '13579' });
    expect(refused).toEqual({
      status: 400,
      body: { error: 'The code is wrong. Check it and try again.' },
    });
    expect(JSON.stringify(refused.body)).not.toContain('13579');
    expect((await server.api('GET', '/api/telegram')).body).toMatchObject({
      state: 'awaiting-code',
    });
    expect(await server.api('POST', '/api/telegram/code', { code: '24680' })).toMatchObject({
      status: 200,
      body: { state: 'signed-in' },
    });
  });

  it('answers a wrong api id with 400 and stays signed out', async () => {
    const { server } = await startBoard();
    const refused = await server.api('POST', '/api/telegram/sign-in', { ...signInBody, apiId: 1 });
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ error: expect.stringContaining('api_id') as string });
    expect((await server.api('GET', '/api/telegram')).body).toMatchObject({ state: 'signed-out' });
  });

  it('refuses malformed sign-in requests', async () => {
    const { server } = await startBoard();
    const attempts = [
      { ...signInBody, apiId: '12345' },
      { ...signInBody, apiId: 0 },
      { ...signInBody, apiHash: '' },
      { apiId: 12345, apiHash: 'abc123hash' },
    ];
    for (const attempt of attempts) {
      expect((await server.api('POST', '/api/telegram/sign-in', attempt)).status).toBe(400);
    }
    expect((await server.api('POST', '/api/telegram/code', {})).status).toBe(400);
    expect((await server.api('POST', '/api/telegram/password', { password: '' })).status).toBe(400);
  });

  it('answers a code with 409 when no sign-in waits for one', async () => {
    const { server } = await startBoard();
    expect((await server.api('POST', '/api/telegram/code', { code: '24680' })).status).toBe(409);
  });

  it('forgets a login in progress when the board restarts', async () => {
    const telegram = fakeTelegram();
    const first = await startBoard(telegram);
    await first.server.api('POST', '/api/telegram/sign-in', signInBody);
    await first.server.close();
    const restarted = await startTestServer({
      home: first.server.home,
      env: { HOME: first.userHome, PATH: '' },
      telegramConnector: telegram.connect,
    });
    expect((await restarted.api('GET', '/api/telegram')).body).toMatchObject({
      state: 'signed-out',
    });
    expect(telegram.world.openConnections).toBe(0);
  });

  it('shows an expired session found when the board starts', async () => {
    const telegram = fakeTelegram();
    const first = await startBoard(telegram);
    await first.server.api('POST', '/api/telegram/sign-in', signInBody);
    await first.server.api('POST', '/api/telegram/code', { code: '24680' });
    await first.server.close();
    telegram.world.revokedSessions.add('fake-session-1');
    const restarted = await startTestServer({
      home: first.server.home,
      env: { HOME: first.userHome, PATH: '' },
      telegramConnector: telegram.connect,
    });
    expect((await restarted.api('GET', '/api/telegram')).body).toMatchObject({
      state: 'session-expired',
      account: { username: 'ada' },
    });
  });

  it('requires the board token', async () => {
    const { server } = await startBoard();
    const response = await fetch(`${server.url}/api/telegram`);
    expect(response.status).toBe(401);
  });

  it('says in plain words that Telegram is out of reach', async () => {
    const { server, telegram } = await startBoard();
    telegram.world.unreachable = true;
    expect(await server.api('POST', '/api/telegram/sign-in', signInBody)).toEqual({
      status: 400,
      body: {
        error:
          'Could not reach Telegram directly. This network may block Telegram; set a proxy in Settings > Network > Proxy.',
      },
    });
  });

  it('writes why Telegram was out of reach to the error log', async () => {
    const { server, telegram } = await startBoard();
    telegram.world.unreachable = true;
    await server.api('POST', '/api/telegram/sign-in', signInBody);
    expect(readFileSync(errorLogPath(server.home), 'utf8')).toContain(
      'server: Error: connect ECONNREFUSED',
    );
  });

  it('answers a sign-in that fails for a reason other than Telegram with a plain 500 and logs the original error', async () => {
    const telegram = fakeTelegram();
    const broken: TelegramConnector = async (credentials, session, proxy) => ({
      ...(await telegram.connect(credentials, session, proxy)),
      sendCode: () =>
        Promise.reject(
          new TypeError("Cannot read properties of undefined (reading 'phoneCodeHash')"),
        ),
    });
    const { server } = await startBoard({ world: telegram.world, connect: broken });
    expect(await server.api('POST', '/api/telegram/sign-in', signInBody)).toEqual({
      status: 500,
      body: { error: 'Internal error' },
    });
    const log = readFileSync(errorLogPath(server.home), 'utf8');
    expect(log).toContain(
      "server: TypeError: Cannot read properties of undefined (reading 'phoneCodeHash')",
    );
    expect(log).toContain('    at ');
    expect(log).not.toContain(signInBody.apiHash);
    expect(log).not.toContain(signInBody.phone);
  });

  it('cancels a login in progress and keeps the stored account of an expired session', async () => {
    const telegram = fakeTelegram();
    const first = await startBoard(telegram);
    await first.server.api('POST', '/api/telegram/sign-in', signInBody);
    await first.server.api('POST', '/api/telegram/code', { code: '24680' });
    await first.server.close();
    telegram.world.revokedSessions.add('fake-session-1');
    const restarted = await startTestServer({
      home: first.server.home,
      env: { HOME: first.userHome, PATH: '' },
      telegramConnector: telegram.connect,
    });
    await restarted.api('POST', '/api/telegram/sign-in', signInBody);
    expect(await restarted.api('POST', '/api/telegram/cancel')).toMatchObject({
      status: 200,
      body: { state: 'session-expired' },
    });
    expect(existsSync(telegramAccountPath(restarted.home))).toBe(true);
  });

  it('answers status quickly and closes quickly while a session check hangs', async () => {
    const telegram = fakeTelegram();
    const first = await startBoard(telegram);
    await first.server.api('POST', '/api/telegram/sign-in', signInBody);
    await first.server.api('POST', '/api/telegram/code', { code: '24680' });
    await first.server.close();
    telegram.world.stuck.add('currentUser');
    const restarted = await startTestServer({
      home: first.server.home,
      env: { HOME: first.userHome, PATH: '' },
      telegramConnector: telegram.connect,
      telegramCheckWaitMs: 300,
    });
    await new Promise((resolve) => setTimeout(resolve, 310));
    const started = Date.now();
    expect((await restarted.api('GET', '/api/telegram')).body).toMatchObject({
      state: 'signed-in',
    });
    await restarted.api('GET', '/api/telegram');
    expect(Date.now() - started).toBeLessThan(250);
    const closing = Date.now();
    await restarted.close();
    expect(Date.now() - closing).toBeLessThan(1000);
  });
});
