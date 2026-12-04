import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  addTelegramBot,
  bindTelegramBot,
  countTelegramBots,
  freeTelegramBots,
  getSession,
  recordSession,
  telegramBotOfSession,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { writeTelegramAccount } from '../../src/telegram/account-file.ts';
import { telegramChannel } from '../../src/telegram/telegram-channel.ts';
import { tmuxAvailable } from '../../src/tmux.ts';
import { startTestServer, tempHome } from '../harness.ts';
import { claudeEntry, testProcesses } from '../process-harness.ts';
import { tempFolder } from '../temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from '../tmux-harness.ts';
import { type FakeBotFather, fakeBotFather } from './fake-bot-father.ts';
import { fakeTelegram } from './fake-telegram.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const userId = '777000123';
const claudePid = 4242;

interface BoardSetup {
  readonly signedIn?: boolean;
  readonly prerequisites?: boolean;
  readonly botFather?: FakeBotFather;
  readonly claudeScript?: string;
}

function installPrerequisites(configFolder: string, bunFolder: string): void {
  mkdirSync(join(configFolder, 'plugins'), { recursive: true });
  writeFileSync(
    join(configFolder, 'plugins', 'installed_plugins.json'),
    JSON.stringify({ version: 2, plugins: { 'telegram@claude-plugins-official': [{}] } }),
  );
  writeFileSync(join(bunFolder, 'bun'), '#!/bin/sh\n');
  chmodSync(join(bunFolder, 'bun'), 0o755);
}

async function boardWithBots(setup: BoardSetup = {}) {
  const home = tempHome();
  if (setup.signedIn !== false) {
    writeTelegramAccount(home, {
      apiId: 12345,
      apiHash: 'hash',
      session: 'fake-session-0',
      userId,
      username: 'ada',
      phone: '15550001111',
    });
  }
  const configFolder = tempFolder('trk-claude-config-');
  const bunFolder = tempFolder('trk-bun-');
  if (setup.prerequisites !== false) installPrerequisites(configFolder, bunFolder);
  const seen = join(tempFolder('trk-seen-'), 'seen');
  const claude = fakeClaude(
    `printf '%s\\n%s\\n%s\\n' "$TELEGRAM_STATE_DIR" "$TRK_CLAUDE_ARGS" "$*" > "${seen}"; ${setup.claudeScript ?? 'sleep 30'}`,
  );
  const { env } = privateTmux({
    TRK_CLAUDE: claude,
    CLAUDE_CONFIG_DIR: configFolder,
    HOME: tempFolder('trk-user-home-'),
    PATH: `${bunFolder}:${process.env['PATH'] ?? ''}`,
  });
  const botFather = setup.botFather ?? fakeBotFather();
  const telegram = fakeTelegram({ botFather });
  const processes = testProcesses({ fixed: new Map([[claudePid, claudeEntry('--resume')]]) });
  const claudeProjects = tempFolder('trk-claude-projects-');
  const server = await startTestServer({
    home,
    env,
    claudeProcesses: processes,
    claudeProjectsFolder: claudeProjects,
    telegramConnector: telegram.connect,
  });
  const folder = tempFolder('trk-bots-project-');
  const project = await server.api('POST', '/api/projects', { path: folder });
  const projectId = (project.body as { id: number }).id;
  const card = await server.api('POST', '/api/cards', { projectId, title: 'Fix login' });
  const cardId = (card.body as { card: { id: number } }).card.id;
  const launchSeen = async () => {
    await waitFor(() => existsSync(seen) && readFileSync(seen, 'utf8').split('\n').length >= 4);
    const [stateDir = '', argsEnv = '', args = ''] = readFileSync(seen, 'utf8').split('\n');
    return { stateDir, argsEnv, args };
  };
  return {
    server,
    home,
    folder,
    projectId,
    cardId,
    botFather,
    processes,
    claudeProjects,
    launchSeen,
    botFatherCalls: () => botFather.calls.length,
  };
}

type Board = Awaited<ReturnType<typeof boardWithBots>>;

function startNewSession(board: Board) {
  return board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {});
}

function boardBot(board: Board, username: string) {
  board.botFather.bots.set(username, {
    botId: '6000000001',
    token: `6000000001:${'B'.repeat(35)}`,
    name: 'Old name',
    description: '',
    about: '',
    userpic: null,
    commands: [],
  });
  return addTelegramBot(board.server.seed, {
    telegramBotId: '6000000001',
    username,
    token: `6000000001:${'B'.repeat(35)}`,
  });
}

function sessionOnCard(board: Board, claudeArgs: readonly string[], pid: number | null = null) {
  recordSession(board.server.seed, {
    id: sessionId,
    projectId: board.projectId,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: board.cardId,
    claudePid: pid,
    claudeArgs,
  });
}

function writeTranscript(projects: string, id: string, cwd: string): void {
  const folder = join(projects, cwd.replaceAll('/', '-'));
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `${id}.jsonl`);
  writeFileSync(
    path,
    `${JSON.stringify({ type: 'user', cwd, message: { role: 'user', content: 'Hello' } })}\n`,
  );
  const modified = new Date('2026-12-01T10:00:00Z');
  utimesSync(path, modified, modified);
}

function modeOf(path: string): number {
  return statSync(path).mode & 0o777;
}

describe.skipIf(!tmuxAvailable())('Telegram bots for sessions the board starts', () => {
  it('starts a new session with its own bot folder, state dir and the Telegram channel', async () => {
    const board = await boardWithBots();
    const response = await startNewSession(board);
    expect(response.status).toBe(201);
    expect(response.body).not.toHaveProperty('telegramNotice');
    const { stateDir, argsEnv, args } = await board.launchSeen();
    expect(stateDir).toMatch(new RegExp(`^${board.home}/telegram/bots/[0-9]+$`));
    expect(args).toBe(`--channels ${telegramChannel}`);
    expect(JSON.parse(argsEnv)).toEqual(['--channels', telegramChannel]);
    expect(modeOf(stateDir)).toBe(0o700);
    expect(modeOf(join(stateDir, '.env'))).toBe(0o600);
    expect(modeOf(join(stateDir, 'access.json'))).toBe(0o600);
    expect(readFileSync(join(stateDir, 'access.json'), 'utf8')).toBe(
      `{"dmPolicy":"allowlist","allowFrom":["${userId}"],"groups":{}}`,
    );
  });

  it('creates a spare bot after the board starts signed in and another after a give-out', async () => {
    const board = await boardWithBots();
    await waitFor(() => countTelegramBots(board.server.seed) === 1);
    await startNewSession(board);
    await waitFor(() => countTelegramBots(board.server.seed) === 2);
    expect(freeTelegramBots(board.server.seed)).toHaveLength(1);
  });

  it('resumes a session with the folder of its bot and keeps the channel', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel]);
    const bot = boardBot(board, 'trk_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    const response = await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.status).toBe(201);
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', bot.telegramBotId));
    expect(args).toBe(`--resume ${sessionId} --channels ${telegramChannel}`);
  });

  it('gives a bot to a session resumed after End took its bot away', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, []);
    const response = await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.body).not.toHaveProperty('telegramNotice');
    const { stateDir, args } = await board.launchSeen();
    const bot = telegramBotOfSession(board.server.seed, sessionId);
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', bot?.telegramBotId ?? 'none'));
    expect(args).toBe(`--resume ${sessionId} --channels ${telegramChannel}`);
    expect(getSession(board.server.seed, sessionId).claudeArgs).toEqual([
      '--channels',
      telegramChannel,
    ]);
  });

  it('resumes a session that uses the default Telegram folder without a bot of its own', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel]);
    await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe('');
    expect(args).toBe(`--resume ${sessionId} --channels ${telegramChannel}`);
    expect(telegramBotOfSession(board.server.seed, sessionId)).toBeNull();
  });

  it('resumes without a bot and says why when the account has as many bots as allowed', async () => {
    const botFather = fakeBotFather();
    botFather.botLimit = 0;
    const board = await boardWithBots({ botFather });
    sessionOnCard(board, []);
    const response = await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.body).toMatchObject({
      telegramNotice: 'Started without a Telegram bot: the account already has 20 bots',
    });
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe('');
    expect(args).toBe(`--resume ${sessionId}`);
  });

  it('gives a bot to a session resumed from the list of sessions on this machine', async () => {
    const board = await boardWithBots();
    const cwd = tempFolder('trk-machine-cwd-');
    writeTranscript(board.claudeProjects, sessionId, cwd);
    const response = await board.server.api('POST', `/api/sessions/${sessionId}/resume`, {});
    expect(response.status).toBe(201);
    const { stateDir, args } = await board.launchSeen();
    const bot = telegramBotOfSession(board.server.seed, sessionId);
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', bot?.telegramBotId ?? 'none'));
    expect(args).toBe(`--resume ${sessionId} --channels ${telegramChannel}`);
  });

  it('frees the bot again when a session from the machine list fails to start', async () => {
    const board = await boardWithBots({ claudeScript: 'exit 1' });
    await waitFor(() => countTelegramBots(board.server.seed) === 1);
    writeTranscript(board.claudeProjects, sessionId, tempFolder('trk-machine-cwd-'));
    const response = await board.server.api('POST', `/api/sessions/${sessionId}/resume`, {});
    expect(response.status).toBe(409);
    expect(board.server.seed.prepare('SELECT count(*) AS count FROM session').get()).toEqual({
      count: 0,
    });
    expect(
      board.server.seed
        .prepare('SELECT count(*) AS count FROM telegram_bot WHERE session_id IS NOT NULL')
        .get(),
    ).toEqual({ count: 0 });
  });

  it('gives a session moved in from outside a bot and remembers the channel for Resume', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus'], claudePid);
    const response = await board.server.api('POST', `/api/sessions/${sessionId}/move`, {});
    expect(response.status).toBe(201);
    const { stateDir, args } = await board.launchSeen();
    const bot = telegramBotOfSession(board.server.seed, sessionId);
    expect(bot).not.toBeNull();
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', bot?.telegramBotId ?? ''));
    expect(args).toBe(`--resume ${sessionId} --model opus --channels ${telegramChannel}`);
    expect(getSession(board.server.seed, sessionId).claudeArgs).toEqual([
      '--model',
      'opus',
      '--channels',
      telegramChannel,
    ]);
  });

  it('leaves a moved session that already uses the default Telegram folder as it was', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    await board.server.api('POST', `/api/sessions/${sessionId}/move`, {});
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe('');
    expect(args).toBe(`--resume ${sessionId} --channels ${telegramChannel}`);
    expect(telegramBotOfSession(board.server.seed, sessionId)).toBeNull();
  });

  it('starts without a bot and says why when the account has as many bots as allowed', async () => {
    const botFather = fakeBotFather();
    botFather.botLimit = 0;
    const board = await boardWithBots({ botFather });
    const response = await startNewSession(board);
    expect(response).toMatchObject({
      status: 201,
      body: { telegramNotice: 'Started without a Telegram bot: the account already has 20 bots' },
    });
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe('');
    expect(args).toBe('');
  });

  it('starts without a bot and says why when BotFather asks to wait', async () => {
    const botFather = fakeBotFather();
    botFather.busyForSeconds = 30;
    const board = await boardWithBots({ botFather });
    const response = await startNewSession(board);
    expect(response.body).toMatchObject({
      telegramNotice: 'Started without a Telegram bot: BotFather asks to wait 30 seconds',
    });
    expect((await board.launchSeen()).stateDir).toBe('');
  });

  it('gives no bot and says nothing while the account is signed out', async () => {
    const board = await boardWithBots({ signedIn: false });
    const response = await startNewSession(board);
    expect(response.status).toBe(201);
    expect(response.body).not.toHaveProperty('telegramNotice');
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe('');
    expect(args).toBe('');
    expect(board.botFatherCalls()).toBe(0);
  });

  it('gives no bot and says nothing while the plugin or Bun is missing', async () => {
    const board = await boardWithBots({ prerequisites: false });
    const response = await startNewSession(board);
    expect(response.body).not.toHaveProperty('telegramNotice');
    expect((await board.launchSeen()).stateDir).toBe('');
    expect(board.botFatherCalls()).toBe(0);
  });
});

describe('the spare bot after sign-in', () => {
  it('creates a spare bot once the account signs in', async () => {
    const configFolder = tempFolder('trk-claude-config-');
    const bunFolder = tempFolder('trk-bun-');
    installPrerequisites(configFolder, bunFolder);
    const botFather = fakeBotFather();
    const server = await startTestServer({
      env: {
        HOME: tempFolder('trk-user-home-'),
        PATH: bunFolder,
        CLAUDE_CONFIG_DIR: configFolder,
        TRK_TMUX_SOCKET: `trk-test-unused-${String(process.pid)}`,
        TRK_CLAUDE: '/nonexistent/claude',
      },
      telegramConnector: fakeTelegram({ botFather }).connect,
    });
    await server.api('POST', '/api/telegram/sign-in', {
      apiId: 12345,
      apiHash: 'abc123hash',
      phone: '+15550001111',
    });
    expect(countTelegramBots(server.seed)).toBe(0);
    await server.api('POST', '/api/telegram/code', { code: '24680' });
    await waitFor(() => countTelegramBots(server.seed) === 1);
  });
});
