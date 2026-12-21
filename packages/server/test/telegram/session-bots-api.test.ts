import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  addTelegramBot,
  bindTelegramBot,
  countTelegramBots,
  errorLogPath,
  freeTelegramBots,
  getSession,
  markTelegramBotGreeted,
  recordSession,
  recordTelegramBotName,
  recordTelegramInstructionsAtStart,
  reserveTelegramBot,
  setCardStatus,
  setTelegramDeclined,
  telegramBotChatOpened,
  telegramBotGreeted,
  telegramBotOfSession,
  telegramBotWithId,
  telegramDeclined,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { writeTelegramAccount } from '../../src/telegram/account-file.ts';
import { telegramChannel } from '../../src/telegram/telegram-channel.ts';
import { tmuxAvailable } from '../../src/tmux.ts';
import { startTestServer, tempHome } from '../harness.ts';
import { boardBehindRelay, openSocket, pairDevice, remoteFetch } from '../paired-device-harness.ts';
import { claudeEntry, testProcesses } from '../process-harness.ts';
import { tempFolder } from '../temp-folder.ts';
import { fakeClaude, privateTmux, waitFor } from '../tmux-harness.ts';
import { fakeBotApi } from './fake-bot-api.ts';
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
  readonly originalArgs?: readonly string[];
  readonly botApiFailure?: Error;
  readonly claudeMissing?: boolean;
  readonly onTerminate?: (pid: number) => void;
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
  const configFolder = tempFolder('tabline-claude-config-');
  const bunFolder = tempFolder('tabline-bun-');
  if (setup.prerequisites !== false) installPrerequisites(configFolder, bunFolder);
  const seen = join(tempFolder('tabline-seen-'), 'seen');
  const claude = fakeClaude(
    `printf '%s\\n%s\\n%s\\n%s\\n' "$TELEGRAM_STATE_DIR" "$TABLINE_CLAUDE_ARGS" "$*" "$TABLINE_TELEGRAM_DECLINED" > "${seen}"; ${setup.claudeScript ?? 'sleep 30'}`,
  );
  const { env } = privateTmux({
    TABLINE_CLAUDE: setup.claudeMissing === true ? '/nonexistent/claude' : claude,
    CLAUDE_CONFIG_DIR: configFolder,
    HOME: tempFolder('tabline-user-home-'),
    PATH: `${bunFolder}:${process.env['PATH'] ?? ''}`,
  });
  const botFather = setup.botFather ?? fakeBotFather();
  const telegram = fakeTelegram({ botFather });
  const processes = testProcesses({
    fixed: new Map([[claudePid, claudeEntry(...(setup.originalArgs ?? ['--resume']))]]),
    ...(setup.onTerminate === undefined ? {} : { onTerminate: setup.onTerminate }),
  });
  const claudeProjects = tempFolder('tabline-claude-projects-');
  const botApi = fakeBotApi();
  botApi.sendFailure = setup.botApiFailure ?? null;
  const server = await startTestServer({
    botApi,
    home,
    env,
    claudeProcesses: processes,
    claudeProjectsFolder: claudeProjects,
    telegramConnector: telegram.connect,
  });
  telegram.world.onStartBot = (username, startParam) => {
    const bot = server.seed
      .prepare('SELECT token FROM telegram_bot WHERE username = ?')
      .get(username);
    botApi.events.push(`startBot ${username}`);
    botApi.queueUpdate(String(bot?.['token']), `/start ${startParam}`);
  };
  const folder = tempFolder('tabline-bots-project-');
  const project = await server.api('POST', '/api/projects', { path: folder });
  const projectId = (project.body as { id: number }).id;
  const card = await server.api('POST', '/api/cards', { projectId, title: 'Fix login' });
  const cardId = (card.body as { card: { id: number } }).card.id;
  const launchSeen = async () => {
    await waitFor(() => existsSync(seen) && readFileSync(seen, 'utf8').split('\n').length >= 5);
    const [stateDir = '', argsEnv = '', args = '', declined = ''] = readFileSync(
      seen,
      'utf8',
    ).split('\n');
    return { stateDir, argsEnv, args, declined };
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
    sent: botApi.sent,
    botApi,
    telegram,
    botFatherCalls: () => botFather.calls.length,
  };
}

type Board = Awaited<ReturnType<typeof boardWithBots>>;

function startNewSession(board: Board, body: Record<string, unknown> = {}) {
  return board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, body);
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

  it('starts a new session without a bot when asked to, telling its hooks so', async () => {
    const board = await boardWithBots();
    const response = await startNewSession(board, { telegramBot: false });
    expect(response).toMatchObject({ status: 201, body: { stages: ['claude'] } });
    expect(await board.launchSeen()).toEqual({
      stateDir: '',
      argsEnv: '[]',
      args: '',
      declined: '1',
    });
  });

  it('starts a new session with the given Claude arguments and the Telegram channel after them', async () => {
    const board = await boardWithBots();
    const response = await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      claudeArgs: ['--model', 'opus', '--channels', 'plugin:other@market'],
    });
    expect(response.status).toBe(201);
    const { argsEnv, args } = await board.launchSeen();
    expect(args).toBe(`--model opus --channels plugin:other@market --channels ${telegramChannel}`);
    expect(JSON.parse(argsEnv)).toEqual([
      '--model',
      'opus',
      '--channels',
      'plugin:other@market',
      '--channels',
      telegramChannel,
    ]);
  });

  it('names the bot of a new session after its card, not its folder', async () => {
    const board = await boardWithBots();
    await startNewSession(board);
    await board.launchSeen();
    const reserved = board.server.seed
      .prepare('SELECT username FROM telegram_bot WHERE reserved_for IS NOT NULL')
      .get() as { username: string };
    expect(board.botFather.bots.get(reserved.username)?.name).toBe('Fix login');
  });

  it('names the bot given at resume after the card of the session', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, []);
    await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    await board.launchSeen();
    const bot = telegramBotOfSession(board.server.seed, sessionId);
    expect(board.botFather.bots.get(bot?.username ?? '')?.name).toBe('Fix login');
  });

  function greetingOf(board: Board, cardLine: string): string {
    return `Ready. Connected to session “Fix login”.\nFolder: ${board.folder}\n${cardLine}\nWrite here to talk to the session. /files lists the files it wrote.`;
  }

  it('says in Telegram that the bot of a new session is ready and remembers it said so', async () => {
    const board = await boardWithBots();
    await startNewSession(board);
    await board.launchSeen();
    await waitFor(() => board.sent.length === 1);
    const bot = board.server.seed
      .prepare('SELECT id, token FROM telegram_bot WHERE reserved_for IS NOT NULL')
      .get() as { id: number; token: string };
    expect(board.sent).toEqual([
      {
        token: bot.token,
        chatId: userId,
        text: greetingOf(board, `Card #${String(board.cardId)}`),
      },
    ]);
    await waitFor(() => telegramBotGreeted(board.server.seed, bot.id));
  });

  it('opens the chat of a new bot and confirms its /start before the bot says it is ready', async () => {
    const board = await boardWithBots();
    await startNewSession(board);
    await board.launchSeen();
    await waitFor(() => board.sent.length === 1);
    const bot = board.server.seed
      .prepare('SELECT id, username, token FROM telegram_bot WHERE reserved_for IS NOT NULL')
      .get() as { id: number; username: string; token: string };
    expect(board.telegram.world.startedBots).toContain(`${bot.username} board`);
    expect(board.botApi.waitingUpdates(bot.token)).toEqual([]);
    expect(telegramBotChatOpened(board.server.seed, bot.id)).toBe(true);
    const { events } = board.botApi;
    const started = events.indexOf(`startBot ${bot.username}`);
    const confirmed = events.findIndex(
      (event, index) => index > started && event.startsWith('getUpdates 1'),
    );
    expect(started).toBeGreaterThanOrEqual(0);
    expect(confirmed).toBeGreaterThan(started);
    expect(events.indexOf(`sendMessage ${userId}`)).toBeGreaterThan(confirmed);
  });

  it('says in Telegram that the bot given at resume is ready', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, []);
    await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    await board.launchSeen();
    await waitFor(() => board.sent.length === 1);
    const bot = telegramBotOfSession(board.server.seed, sessionId);
    expect(board.sent).toEqual([
      {
        token: bot?.token,
        chatId: userId,
        text: greetingOf(board, `Card #${String(board.cardId)}`),
      },
    ]);
  });

  it('starts a resumed session before the chat of its new bot opens and greets only after its /start', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, []);
    const startedBots: string[] = [];
    board.telegram.world.onStartBot = (username) => {
      board.botApi.events.push(`startBot ${username}`);
      startedBots.push(username);
    };
    const response = await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.status).toBe(201);
    await board.launchSeen();
    await waitFor(() => startedBots.length === 1);
    expect(board.sent).toEqual([]);
    const bot = telegramBotOfSession(board.server.seed, sessionId);
    board.botApi.queueUpdate(bot?.token ?? '', '/start board');
    await waitFor(() => board.sent.length === 1);
    const { events } = board.botApi;
    const started = events.indexOf(`startBot ${bot?.username ?? ''}`);
    const confirmed = events.findIndex(
      (event, index) => index > started && event.startsWith('getUpdates 1'),
    );
    expect(started).toBeGreaterThanOrEqual(0);
    expect(confirmed).toBeGreaterThan(started);
    expect(events.indexOf(`sendMessage ${userId}`)).toBeGreaterThan(confirmed);
  });

  it('stays quiet when a session resumes with the bot that already said it is ready', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel]);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    markTelegramBotGreeted(board.server.seed, bot.id);
    const response = await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(response.status).toBe(201);
    await board.launchSeen();
    expect(board.sent).toEqual([]);
  });

  it('starts the session and logs the failure without the token when the bot cannot say it is ready', async () => {
    const token = `7000000001:${'A'.repeat(34)}1`;
    const board = await boardWithBots({
      botApiFailure: new Error(`fetch failed for https://api.telegram.org/bot${token}/sendMessage`),
    });
    const response = await startNewSession(board);
    expect(response.status).toBe(201);
    await board.launchSeen();
    await waitFor(
      () =>
        existsSync(errorLogPath(board.home)) &&
        readFileSync(errorLogPath(board.home), 'utf8').includes('could not say'),
    );
    const log = readFileSync(errorLogPath(board.home), 'utf8');
    expect(log).toContain('@tabline_');
    expect(log).not.toContain(token);
    const bot = board.server.seed
      .prepare('SELECT id FROM telegram_bot WHERE reserved_for IS NOT NULL')
      .get() as { id: number };
    expect(telegramBotGreeted(board.server.seed, bot.id)).toBe(false);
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
    const bot = boardBot(board, 'tabline_00000001_bot');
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
    const cwd = tempFolder('tabline-machine-cwd-');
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
    writeTranscript(board.claudeProjects, sessionId, tempFolder('tabline-machine-cwd-'));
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

  it('gives no bot and says nothing while Telegram is off, and gives one again once it is on', async () => {
    const board = await boardWithBots();
    await board.server.api('POST', '/api/telegram', { enabled: false });
    const response = await startNewSession(board);
    expect(response).toMatchObject({ status: 201, body: { stages: ['claude'] } });
    expect(response.body).not.toHaveProperty('telegramNotice');
    expect(await board.launchSeen()).toMatchObject({ stateDir: '', args: '', declined: '' });
    await board.server.api('POST', '/api/telegram', { enabled: true });
    sessionOnCard(board, []);
    await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(telegramBotOfSession(board.server.seed, sessionId)).not.toBeNull();
  });

  it('resumes a session without its bot while Telegram is off and frees the bot', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus', '--channels', telegramChannel]);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    await board.server.api('POST', '/api/telegram', { enabled: false });
    expect(telegramBotOfSession(board.server.seed, sessionId)?.username).toBe(
      'tabline_00000001_bot',
    );
    await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe('');
    expect(args).toBe(`--resume ${sessionId} --model opus`);
    expect(telegramBotOfSession(board.server.seed, sessionId)).toBeNull();
    expect(telegramDeclined(board.server.seed, sessionId)).toBe(false);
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
    expect(board.telegram.world.startedBots).toEqual([]);
  });

  it('gives no bot and says nothing while the plugin or Bun is missing', async () => {
    const board = await boardWithBots({ prerequisites: false });
    const response = await startNewSession(board);
    expect(response.body).not.toHaveProperty('telegramNotice');
    expect((await board.launchSeen()).stateDir).toBe('');
    expect(board.botFatherCalls()).toBe(0);
  });
});

function heldBotFather() {
  const botFather = fakeBotFather();
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const createBot = botFather.createBot;
  const holding: FakeBotFather = {
    ...botFather,
    createBot: async (name, username) => {
      await held;
      return createBot(name, username);
    },
  };
  return { botFather: holding, release };
}

function launchStagesOf(board: Board) {
  return board.server.api('GET', `/api/cards/${String(board.cardId)}/launch`);
}

describe.skipIf(!tmuxAvailable())('the stages of a new session launch', () => {
  it('reports the Telegram and BotFather stages while BotFather creates the bot', async () => {
    const { botFather, release } = heldBotFather();
    const board = await boardWithBots({ botFather });
    const launching = startNewSession(board);
    let shown = await launchStagesOf(board);
    for (
      let polls = 0;
      polls < 100 && !JSON.stringify(shown.body).includes('bot-father');
      polls++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      shown = await launchStagesOf(board);
    }
    expect(shown.body).toEqual({ stages: ['telegram', 'bot-father'] });
    release();
    const response = await launching;
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      stages: ['telegram', 'bot-father', 'bot-chat', 'claude'],
    });
    expect((await launchStagesOf(board)).body).toEqual({ stages: [] });
  });

  it('reports only the Claude Code stage when the board gives no bot', async () => {
    const board = await boardWithBots({ signedIn: false });
    const response = await startNewSession(board);
    expect(response.body).toMatchObject({ stages: ['claude'] });
  });

  it('answers a failed launch with the stages it reached, the failed one last', async () => {
    const board = await boardWithBots({ claudeMissing: true });
    const response = await startNewSession(board);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      error: expect.stringContaining('/nonexistent/claude exited as soon as it started') as unknown,
      stages: ['telegram', 'bot-chat', 'claude'],
    });
    expect((await launchStagesOf(board)).body).toEqual({ stages: [] });
  });

  it('reports no stages for a card with no launch running', async () => {
    const board = await boardWithBots({ signedIn: false });
    expect((await launchStagesOf(board)).body).toEqual({ stages: [] });
  });
});

describe('the spare bot after sign-in', () => {
  it('creates a spare bot once the account signs in', async () => {
    const configFolder = tempFolder('tabline-claude-config-');
    const bunFolder = tempFolder('tabline-bun-');
    installPrerequisites(configFolder, bunFolder);
    const botFather = fakeBotFather();
    const server = await startTestServer({
      env: {
        HOME: tempFolder('tabline-user-home-'),
        PATH: bunFolder,
        CLAUDE_CONFIG_DIR: configFolder,
        TABLINE_TMUX_SOCKET: `tabline-test-unused-${String(process.pid)}`,
        TABLINE_CLAUDE: '/nonexistent/claude',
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

const telegramPath = `/api/sessions/${sessionId}/telegram`;
const otherSessionId = '1b2c3d4e-1b2c-4d3e-9b2c-3d4e1b2c3d4e';

describe.skipIf(!tmuxAvailable())('the Telegram section of session settings', () => {
  it('shows the bot of a session', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel]);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    expect(await board.server.api('GET', telegramPath)).toEqual({
      status: 200,
      body: {
        bot: { username: 'tabline_00000001_bot' },
        ownBot: false,
        declined: false,
        connectable: false,
        outsideBoard: false,
        instructions: null,
        instructionsApplyAfterRestart: false,
      },
    });
  });

  it('shows a session that uses the default Telegram folder as using its own bot', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel]);
    expect((await board.server.api('GET', telegramPath)).body).toEqual({
      bot: null,
      ownBot: true,
      declined: false,
      connectable: false,
      outsideBoard: false,
      instructions: null,
      instructionsApplyAfterRestart: false,
    });
  });

  it('connects a bot by restarting the session with its folder and the channel', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus'], claudePid);
    const response = await board.server.api('POST', `${telegramPath}/connect`, {});
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ sessionId });
    expect(board.processes.terminated).toEqual([claudePid]);
    const bot = telegramBotOfSession(board.server.seed, sessionId);
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', bot?.telegramBotId ?? 'none'));
    expect(args).toBe(`--resume ${sessionId} --model opus --channels ${telegramChannel}`);
    expect(getSession(board.server.seed, sessionId).claudeArgs).toEqual([
      '--model',
      'opus',
      '--channels',
      telegramChannel,
    ]);
  });

  it('says in Telegram that a bot connected to a running session is ready', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, [], claudePid);
    await board.server.api('POST', `${telegramPath}/connect`, {});
    await board.launchSeen();
    await waitFor(() => board.sent.length === 1);
    expect(board.sent[0]?.text).toContain('Ready. Connected to session “Fix login”.');
    expect(board.sent[0]?.token).toBe(telegramBotOfSession(board.server.seed, sessionId)?.token);
  });

  it('restarts without a bot and says why when connecting finds no bot to give', async () => {
    const botFather = fakeBotFather();
    botFather.botLimit = 0;
    const board = await boardWithBots({ botFather });
    sessionOnCard(board, [], claudePid);
    const response = await board.server.api('POST', `${telegramPath}/connect`, {});
    expect(response).toMatchObject({
      status: 201,
      body: { telegramNotice: 'Started without a Telegram bot: the account already has 20 bots' },
    });
    expect((await board.launchSeen()).stateDir).toBe('');
  });

  it('recognises its own bot from the running Claude Code when its flags were never recorded', async () => {
    const board = await boardWithBots({
      originalArgs: ['--model', 'opus', '--channels', telegramChannel],
    });
    sessionOnCard(board, [], claudePid);
    board.server.seed.prepare('UPDATE session SET claude_args = NULL').run();
    expect((await board.server.api('GET', telegramPath)).body).toMatchObject({
      ownBot: true,
      connectable: false,
      outsideBoard: true,
    });
    expect((await board.server.api('POST', `${telegramPath}/connect`, {})).status).toBe(409);
    expect(board.processes.terminated).toEqual([]);
  });

  it('keeps the flags of the running Claude Code when it connects a session that never recorded them', async () => {
    const board = await boardWithBots({ originalArgs: ['--model', 'opus'] });
    sessionOnCard(board, [], claudePid);
    board.server.seed.prepare('UPDATE session SET claude_args = NULL').run();
    expect((await board.server.api('GET', telegramPath)).body).toMatchObject({
      ownBot: false,
      connectable: true,
    });
    const response = await board.server.api('POST', `${telegramPath}/connect`, {});
    expect(response.status).toBe(201);
    const { args } = await board.launchSeen();
    expect(args).toBe(`--resume ${sessionId} --model opus --channels ${telegramChannel}`);
  });

  it('refuses to connect a running session whose flags it cannot read', async () => {
    const board = await boardWithBots({ originalArgs: ['--resume', '--unknown-flag'] });
    sessionOnCard(board, [], claudePid);
    board.server.seed.prepare('UPDATE session SET claude_args = NULL').run();
    expect((await board.server.api('GET', telegramPath)).body).toMatchObject({
      connectable: false,
    });
    expect(await board.server.api('POST', `${telegramPath}/connect`, {})).toEqual({
      status: 409,
      body: {
        error:
          'The board cannot tell how this session was started, so it cannot restart it with a bot',
      },
    });
    expect(board.processes.terminated).toEqual([]);
  });

  it('refuses to connect while the account is signed out and leaves the session running', async () => {
    const board = await boardWithBots({ signedIn: false });
    sessionOnCard(board, [], claudePid);
    expect(await board.server.api('POST', `${telegramPath}/connect`, {})).toEqual({
      status: 409,
      body: { error: 'Sign in to Telegram on the Remote tab to give sessions bots' },
    });
    expect(board.processes.terminated).toEqual([]);
  });

  it('refuses to connect or create a bot while Telegram is off and leaves the session running', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, [], claudePid);
    await board.server.api('POST', '/api/telegram', { enabled: false });
    const refusal = {
      status: 409,
      body: { error: 'Telegram is off; turn it on on the Remote tab to give sessions bots' },
    };
    expect(await board.server.api('POST', `${telegramPath}/connect`, {})).toEqual(refusal);
    expect(await board.server.api('POST', `${telegramPath}/bots`, {})).toEqual(refusal);
    expect(board.processes.terminated).toEqual([]);
  });

  it('refuses to connect a session that uses the default Telegram folder', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    const response = await board.server.api('POST', `${telegramPath}/connect`, {});
    expect(response.status).toBe(409);
    expect(board.processes.terminated).toEqual([]);
    expect(getSession(board.server.seed, sessionId).claudeArgs).toEqual([
      '--channels',
      telegramChannel,
    ]);
  });

  async function profileOfSession(board: Board, args: readonly string[]): Promise<string> {
    const wrapper = join(tempFolder('tabline-bin-'), 'claude-issue');
    writeFileSync(wrapper, '#!/bin/sh\nexit 0\n');
    chmodSync(wrapper, 0o755);
    const created = await board.server.api('POST', '/api/launch-profiles', {
      name: 'Issue',
      command: wrapper,
      args,
      environment: [],
    });
    const { profiles } = created.body as { profiles: readonly { id: number }[] };
    await board.server.api('PUT', `/api/sessions/${sessionId}/launch-profile`, {
      profileId: profiles[0]?.id ?? 0,
    });
    return wrapper;
  }

  it('leaves the session running when the command of its profile is gone at connect', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus'], claudePid);
    const wrapper = await profileOfSession(board, []);
    rmSync(wrapper);
    expect(await board.server.api('POST', `${telegramPath}/connect`, {})).toEqual({
      status: 409,
      body: { error: `${wrapper} is not an executable file` },
    });
    expect(board.processes.terminated).toEqual([]);
    expect(telegramBotOfSession(board.server.seed, sessionId)).toBeNull();
  });

  it('counts the Telegram channel of the launch profile as the own bot of the session', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus'], claudePid);
    await profileOfSession(board, ['--channels', telegramChannel]);
    expect((await board.server.api('GET', telegramPath)).body).toMatchObject({
      ownBot: true,
      connectable: false,
    });
    expect(await board.server.api('POST', `${telegramPath}/connect`, {})).toEqual({
      status: 409,
      body: { error: 'The session uses your own Telegram bot' },
    });
    expect(board.processes.terminated).toEqual([]);
  });

  it('disconnects the bot by restarting without the channel or its folder', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus', '--channels', telegramChannel], claudePid);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    const response = await board.server.api('POST', `${telegramPath}/disconnect`, {});
    expect(response.status).toBe(201);
    expect(board.processes.terminated).toEqual([claudePid]);
    expect(telegramBotOfSession(board.server.seed, sessionId)).toBeNull();
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe('');
    expect(args).toBe(`--resume ${sessionId} --model opus`);
    expect(getSession(board.server.seed, sessionId).claudeArgs).toEqual(['--model', 'opus']);
  });

  it('gives a disconnected session no bot on its next Resume until it is connected again', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    await board.server.api('POST', `${telegramPath}/disconnect`, {});
    await board.launchSeen();
    board.server.seed.prepare('UPDATE session SET tmux_target = NULL, claude_pid = NULL').run();
    const resumed = await board.server.api('POST', `/api/cards/${String(board.cardId)}/sessions`, {
      resume: sessionId,
    });
    expect(resumed.status).toBe(201);
    expect(telegramBotOfSession(board.server.seed, sessionId)).toBeNull();
  });

  it('resumes without a bot when asked to, frees the bot and reports the session as declined', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel, '--model', 'opus']);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    const resumed = await startNewSession(board, { resume: sessionId, telegramBot: false });
    expect(resumed.status).toBe(201);
    expect(await board.launchSeen()).toMatchObject({
      stateDir: '',
      args: `--resume ${sessionId} --model opus`,
    });
    expect((await board.server.api('GET', telegramPath)).body).toMatchObject({
      bot: null,
      declined: true,
    });
  });

  it('keeps the bot of a session whose resume without it fails to launch', async () => {
    const board = await boardWithBots({ claudeScript: 'exit 3' });
    sessionOnCard(board, ['--channels', telegramChannel, '--model', 'opus']);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    const resumed = await startNewSession(board, { resume: sessionId, telegramBot: false });
    expect(resumed.status).toBe(409);
    expect(telegramBotOfSession(board.server.seed, sessionId)?.telegramBotId).toBe(
      bot.telegramBotId,
    );
    expect(telegramDeclined(board.server.seed, sessionId)).toBe(false);
    expect(getSession(board.server.seed, sessionId).claudeArgs).toEqual([
      '--channels',
      telegramChannel,
      '--model',
      'opus',
    ]);
  });

  it('gives a session that declined its bot one again when it is resumed with a bot', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, []);
    setTelegramDeclined(board.server.seed, sessionId, true);
    const resumed = await startNewSession(board, { resume: sessionId, telegramBot: true });
    expect(resumed.status).toBe(201);
    expect((await board.launchSeen()).args).toContain(`--channels ${telegramChannel}`);
    expect(telegramBotOfSession(board.server.seed, sessionId)).not.toBeNull();
    expect(telegramDeclined(board.server.seed, sessionId)).toBe(false);
  });

  it('refuses to disconnect a session without a board bot', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    const response = await board.server.api('POST', `${telegramPath}/disconnect`, {});
    expect(response.status).toBe(409);
    expect(board.processes.terminated).toEqual([]);
  });

  it('stores the instructions of a session and the default for every session', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, []);
    expect(
      await board.server.api('PUT', `${telegramPath}/instructions`, {
        instructions: 'Report only when done.',
      }),
    ).toMatchObject({ status: 200, body: { instructions: 'Report only when done.' } });
    expect((await board.server.api('GET', telegramPath)).body).toMatchObject({
      instructions: 'Report only when done.',
    });
    await board.server.api('PUT', `${telegramPath}/instructions`, { instructions: null });
    expect((await board.server.api('GET', telegramPath)).body).toMatchObject({
      instructions: null,
    });
    expect(await board.server.api('GET', '/api/telegram/instructions')).toEqual({
      status: 200,
      body: { instructions: '' },
    });
    expect(
      await board.server.api('PUT', '/api/telegram/instructions', { instructions: 'Be brief.' }),
    ).toEqual({ status: 200, body: { instructions: 'Be brief.' } });
    expect((await board.server.api('GET', '/api/telegram/instructions')).body).toEqual({
      instructions: 'Be brief.',
    });
  });

  it('says saved instructions apply after a restart only while they differ from those the running session started with', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    recordTelegramInstructionsAtStart(board.server.seed, sessionId, '');
    expect(
      (
        await board.server.api('PUT', `${telegramPath}/instructions`, {
          instructions: 'Report only when done.',
        })
      ).body,
    ).toMatchObject({ instructionsApplyAfterRestart: true });
    expect(
      (await board.server.api('PUT', `${telegramPath}/instructions`, { instructions: null })).body,
    ).toMatchObject({ instructionsApplyAfterRestart: false });
  });

  it('says nothing needs a restart for a session that is not running or has no board bot', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel]);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    const instructions = { instructions: 'Report only when done.' };
    expect(
      (await board.server.api('PUT', `${telegramPath}/instructions`, instructions)).body,
    ).toMatchObject({ instructionsApplyAfterRestart: false });
    recordSession(board.server.seed, {
      id: otherSessionId,
      projectId: board.projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: board.cardId,
      claudePid,
      claudeArgs: ['--model', 'opus'],
    });
    expect(
      (
        await board.server.api(
          'PUT',
          `/api/sessions/${otherSessionId}/telegram/instructions`,
          instructions,
        )
      ).body,
    ).toMatchObject({ instructionsApplyAfterRestart: false });
  });

  it('restarts the session with its flags and its bot to apply new instructions', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus', '--channels', telegramChannel], claudePid);
    const bot = boardBot(board, 'tabline_00000001_bot');
    bindTelegramBot(board.server.seed, bot.telegramBotId, sessionId);
    const response = await board.server.api('POST', `${telegramPath}/restart`, {});
    expect(response.status).toBe(201);
    expect(board.processes.terminated).toEqual([claudePid]);
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', bot.telegramBotId));
    expect(args).toBe(`--resume ${sessionId} --model opus --channels ${telegramChannel}`);
  });

  it('refuses instructions that are not text or are too long', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, []);
    expect(
      (await board.server.api('PUT', `${telegramPath}/instructions`, { instructions: 5 })).status,
    ).toBe(400);
    expect(
      (
        await board.server.api('PUT', '/api/telegram/instructions', {
          instructions: 'x'.repeat(2001),
        })
      ).status,
    ).toBe(400);
  });
});

function poolBot(board: Board, username: string, number: number, name: string) {
  const telegramBotId = String(6_100_000_000 + number);
  const token = `${telegramBotId}:${'C'.repeat(34)}${String(number % 10)}`;
  board.botFather.bots.set(username, {
    botId: telegramBotId,
    token,
    name,
    description: '',
    about: '',
    userpic: null,
    commands: [],
  });
  const bot = addTelegramBot(board.server.seed, { telegramBotId, username, token });
  recordTelegramBotName(board.server.seed, bot.id, name);
  return bot;
}

async function otherSessionOnCard(board: Board) {
  const card = await board.server.api('POST', '/api/cards', {
    projectId: board.projectId,
    title: 'Write docs',
  });
  const otherCardId = (card.body as { card: { id: number } }).card.id;
  recordSession(board.server.seed, {
    id: otherSessionId,
    projectId: board.projectId,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: otherCardId,
    claudePid: null,
    claudeArgs: ['--model', 'sonnet', '--channels', telegramChannel],
  });
  return otherCardId;
}

describe.skipIf(!tmuxAvailable())('choosing the bot of a session', () => {
  it('lists every bot with its name and who holds it', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    const otherCardId = await otherSessionOnCard(board);
    const own = poolBot(board, 'tabline_own_bot', 1, 'Fix login');
    const held = poolBot(board, 'tabline_held_bot', 2, 'Write docs');
    const reserved = poolBot(board, 'tabline_reserved_bot', 3, 'Starting');
    poolBot(board, 'tabline_free_bot', 4, 'Claude Code session');
    bindTelegramBot(board.server.seed, own.telegramBotId, sessionId);
    bindTelegramBot(board.server.seed, held.telegramBotId, otherSessionId);
    reserveTelegramBot(board.server.seed, reserved.id, 'tabline-starting');
    const response = await board.server.api('GET', `${telegramPath}/bots`);
    expect(response.status).toBe(200);
    const { bots } = response.body as { bots: readonly { username: string }[] };
    expect(bots.filter((bot) => !spareUsernamePattern.test(bot.username))).toEqual([
      { username: 'tabline_own_bot', name: 'Fix login', holder: { kind: 'this-session' } },
      {
        username: 'tabline_held_bot',
        name: 'Write docs',
        holder: {
          kind: 'other-session',
          sessionId: otherSessionId,
          sessionTitle: 'Write docs',
          cardId: otherCardId,
        },
      },
      { username: 'tabline_reserved_bot', name: 'Starting', holder: { kind: 'reserved' } },
      { username: 'tabline_free_bot', name: 'Claude Code session', holder: { kind: 'free' } },
    ]);
  });

  it('switches to a free bot by freeing the old one, binding the new one and restarting', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus', '--channels', telegramChannel], claudePid);
    const old = poolBot(board, 'tabline_old_bot', 1, 'Fix login');
    const chosen = poolBot(board, 'tabline_chosen_bot', 2, 'Claude Code session');
    bindTelegramBot(board.server.seed, old.telegramBotId, sessionId);
    const response = await board.server.api('POST', `${telegramPath}/bot`, {
      username: 'tabline_chosen_bot',
      holderSessionId: null,
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ sessionId });
    expect(board.processes.terminated).toEqual([claudePid]);
    expect(telegramBotOfSession(board.server.seed, sessionId)?.username).toBe('tabline_chosen_bot');
    expect(telegramBotWithId(board.server.seed, old.telegramBotId)?.sessionId).toBeNull();
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', chosen.telegramBotId));
    expect(args).toBe(`--resume ${sessionId} --model opus --channels ${telegramChannel}`);
    await waitFor(() => board.sent.some((message) => message.token === chosen.token));
    expect(board.sent.find((message) => message.token === chosen.token)?.text).toContain(
      'Ready. Connected to session “Fix login”.',
    );
    await waitFor(() => board.botFather.bots.get('tabline_chosen_bot')?.name === 'Fix login');
  });

  it('gives a session without a bot the chosen one and restarts it with the channel', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus'], claudePid);
    const chosen = poolBot(board, 'tabline_chosen_bot', 2, 'Claude Code session');
    const response = await board.server.api('POST', `${telegramPath}/bot`, {
      username: 'tabline_chosen_bot',
      holderSessionId: null,
    });
    expect(response.status).toBe(201);
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', chosen.telegramBotId));
    expect(args).toBe(`--resume ${sessionId} --model opus --channels ${telegramChannel}`);
  });

  it('moves a bot from another session, which keeps no bot and drops the channel', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    await otherSessionOnCard(board);
    const old = poolBot(board, 'tabline_old_bot', 1, 'Fix login');
    const moved = poolBot(board, 'tabline_moved_bot', 2, 'Write docs');
    bindTelegramBot(board.server.seed, old.telegramBotId, sessionId);
    bindTelegramBot(board.server.seed, moved.telegramBotId, otherSessionId);
    markTelegramBotGreeted(board.server.seed, moved.id);
    const response = await board.server.api('POST', `${telegramPath}/bot`, {
      username: 'tabline_moved_bot',
      holderSessionId: otherSessionId,
    });
    expect(response.status).toBe(201);
    expect(telegramBotOfSession(board.server.seed, sessionId)?.username).toBe('tabline_moved_bot');
    expect(telegramBotOfSession(board.server.seed, otherSessionId)).toBeNull();
    expect(telegramBotWithId(board.server.seed, old.telegramBotId)?.sessionId).toBeNull();
    expect(getSession(board.server.seed, otherSessionId).claudeArgs).toEqual(['--model', 'sonnet']);
    expect((await board.launchSeen()).stateDir).toBe(
      join(board.home, 'telegram', 'bots', moved.telegramBotId),
    );
    await waitFor(() => board.sent.some((message) => message.token === moved.token));
  });

  it('leaves the session alone when the chosen bot is already its bot', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    const own = poolBot(board, 'tabline_own_bot', 1, 'Fix login');
    bindTelegramBot(board.server.seed, own.telegramBotId, sessionId);
    expect(
      await board.server.api('POST', `${telegramPath}/bot`, {
        username: 'tabline_own_bot',
        holderSessionId: sessionId,
      }),
    ).toEqual({ status: 200, body: { sessionId, unchanged: true } });
    expect(board.processes.terminated).toEqual([]);
  });

  it('starts a stopped session with the bot it was switched to when the bot is chosen again', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel]);
    const own = poolBot(board, 'tabline_own_bot', 1, 'Fix login');
    bindTelegramBot(board.server.seed, own.telegramBotId, sessionId);
    const response = await board.server.api('POST', `${telegramPath}/bot`, {
      username: 'tabline_own_bot',
      holderSessionId: sessionId,
    });
    expect(response.status).toBe(201);
    expect((await board.launchSeen()).stateDir).toBe(
      join(board.home, 'telegram', 'bots', own.telegramBotId),
    );
  });

  it('refuses without restarting when the bot is no longer held by the holder the user saw', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    await otherSessionOnCard(board);
    const chosen = poolBot(board, 'tabline_chosen_bot', 2, 'Write docs');
    bindTelegramBot(board.server.seed, chosen.telegramBotId, otherSessionId);
    expect(
      await board.server.api('POST', `${telegramPath}/bot`, {
        username: 'tabline_chosen_bot',
        holderSessionId: null,
      }),
    ).toEqual({
      status: 409,
      body: { error: '@tabline_chosen_bot was just taken by «Write docs», choose again' },
    });
    expect(board.processes.terminated).toEqual([]);
  });

  it('keeps the old bot and starts the session again when a launch reserves the chosen bot while Claude Code stops', async () => {
    let reserveDuringStop: () => void = () => undefined;
    const board = await boardWithBots({
      onTerminate: () => {
        reserveDuringStop();
      },
    });
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    const old = poolBot(board, 'tabline_old_bot', 1, 'Fix login');
    const chosen = poolBot(board, 'tabline_chosen_bot', 2, 'Claude Code session');
    bindTelegramBot(board.server.seed, old.telegramBotId, sessionId);
    reserveDuringStop = () => {
      reserveTelegramBot(board.server.seed, chosen.id, 'tabline-starting');
    };
    expect(
      await board.server.api('POST', `${telegramPath}/bot`, {
        username: 'tabline_chosen_bot',
        holderSessionId: null,
      }),
    ).toEqual({
      status: 409,
      body: {
        error: '@tabline_chosen_bot was just taken by a session that is starting, choose again',
      },
    });
    expect(telegramBotOfSession(board.server.seed, sessionId)?.username).toBe('tabline_old_bot');
    expect(telegramBotWithId(board.server.seed, chosen.telegramBotId)?.reservedFor).toBe(
      'tabline-starting',
    );
    expect((await board.launchSeen()).stateDir).toBe(
      join(board.home, 'telegram', 'bots', old.telegramBotId),
    );
  });

  it('keeps the old bot when another session takes the chosen bot while Claude Code stops', async () => {
    let bindDuringStop: () => void = () => undefined;
    const board = await boardWithBots({
      onTerminate: () => {
        bindDuringStop();
      },
    });
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    await otherSessionOnCard(board);
    const old = poolBot(board, 'tabline_old_bot', 1, 'Fix login');
    const chosen = poolBot(board, 'tabline_chosen_bot', 2, 'Claude Code session');
    bindTelegramBot(board.server.seed, old.telegramBotId, sessionId);
    bindDuringStop = () => {
      bindTelegramBot(board.server.seed, chosen.telegramBotId, otherSessionId);
    };
    expect(
      await board.server.api('POST', `${telegramPath}/bot`, {
        username: 'tabline_chosen_bot',
        holderSessionId: null,
      }),
    ).toEqual({
      status: 409,
      body: { error: '@tabline_chosen_bot was just taken by «Write docs», choose again' },
    });
    expect(telegramBotOfSession(board.server.seed, otherSessionId)?.username).toBe(
      'tabline_chosen_bot',
    );
    expect(telegramBotOfSession(board.server.seed, sessionId)?.username).toBe('tabline_old_bot');
  });

  it('holds the session losing the bot until the move is done', async () => {
    const finished: string[] = [];
    let changeOther: () => void = () => undefined;
    const board = await boardWithBots({
      onTerminate: () => {
        changeOther();
      },
    });
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    await otherSessionOnCard(board);
    poolBot(board, 'tabline_mine_bot', 1, 'Fix login');
    const moved = poolBot(board, 'tabline_theirs_bot', 2, 'Write docs');
    bindTelegramBot(board.server.seed, '6100000001', sessionId);
    bindTelegramBot(board.server.seed, moved.telegramBotId, otherSessionId);
    let otherChanged: Promise<unknown> = Promise.resolve();
    changeOther = () => {
      otherChanged = board.server
        .api('PUT', `/api/sessions/${otherSessionId}/launch-profile`, { profileId: null })
        .then(() => finished.push('other session'));
    };
    const response = await board.server.api('POST', `${telegramPath}/bot`, {
      username: 'tabline_theirs_bot',
      holderSessionId: otherSessionId,
    });
    finished.push('move');
    await otherChanged;
    expect(response.status).toBe(201);
    expect(finished).toEqual(['move', 'other session']);
  });

  it('refuses a holder that is not a session id or null', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    poolBot(board, 'tabline_chosen_bot', 2, 'Claude Code session');
    expect(
      (
        await board.server.api('POST', `${telegramPath}/bot`, {
          username: 'tabline_chosen_bot',
          holderSessionId: 5,
        })
      ).status,
    ).toBe(400);
  });

  it('switches once when the same bot is chosen twice at the same time', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    const old = poolBot(board, 'tabline_old_bot', 1, 'Fix login');
    poolBot(board, 'tabline_chosen_bot', 2, 'Claude Code session');
    bindTelegramBot(board.server.seed, old.telegramBotId, sessionId);
    const choose = () =>
      board.server.api('POST', `${telegramPath}/bot`, {
        username: 'tabline_chosen_bot',
        holderSessionId: null,
      });
    const statuses = (await Promise.all([choose(), choose()])).map((response) => response.status);
    expect(statuses.sort()).toEqual([200, 201]);
    expect(board.processes.terminated).toEqual([claudePid]);
  });

  it('refuses a reserved bot, an unknown bot and a malformed name without restarting', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    const reserved = poolBot(board, 'tabline_reserved_bot', 3, 'Starting');
    reserveTelegramBot(board.server.seed, reserved.id, 'tabline-starting');
    expect(
      await board.server.api('POST', `${telegramPath}/bot`, {
        username: 'tabline_reserved_bot',
        holderSessionId: null,
      }),
    ).toEqual({
      status: 409,
      body: {
        error: '@tabline_reserved_bot was just taken by a session that is starting, choose again',
      },
    });
    expect(
      (
        await board.server.api('POST', `${telegramPath}/bot`, {
          username: 'tabline_missing_bot',
          holderSessionId: null,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await board.server.api('POST', `${telegramPath}/bot`, {
          username: 'not a bot',
          holderSessionId: null,
        })
      ).status,
    ).toBe(400);
    expect(board.processes.terminated).toEqual([]);
  });

  it('switches a session from its own bot to the chosen bot, keeping the channel', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus', '--channels', telegramChannel], claudePid);
    const chosen = poolBot(board, 'tabline_chosen_bot', 2, 'Claude Code session');
    const response = await board.server.api('POST', `${telegramPath}/bot`, {
      username: 'tabline_chosen_bot',
      holderSessionId: null,
    });
    expect(response.status).toBe(201);
    expect(board.processes.terminated).toEqual([claudePid]);
    expect(telegramBotOfSession(board.server.seed, sessionId)?.username).toBe('tabline_chosen_bot');
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', chosen.telegramBotId));
    expect(args).toBe(`--resume ${sessionId} --model opus --channels ${telegramChannel}`);
    expect((await board.server.api('GET', telegramPath)).body).toMatchObject({
      bot: { username: 'tabline_chosen_bot' },
      ownBot: false,
    });
  });

  it('switches a session whose launch profile carries the channel without adding it twice', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--model', 'opus'], claudePid);
    const seen = join(tempFolder('tabline-profile-seen-'), 'seen');
    const wrapper = join(tempFolder('tabline-bin-'), 'claude-own-bot');
    writeFileSync(
      wrapper,
      `#!/bin/sh\nprintf '%s\\n%s\\n' "$TELEGRAM_STATE_DIR" "$*" > "${seen}"\nsleep 30\n`,
    );
    chmodSync(wrapper, 0o755);
    const profiles = await board.server.api('POST', '/api/launch-profiles', {
      name: 'Own bot',
      command: wrapper,
      args: ['--channels', telegramChannel],
      environment: [],
    });
    const [profile] = (profiles.body as { profiles: readonly { id: number }[] }).profiles;
    await board.server.api('PUT', `/api/sessions/${sessionId}/launch-profile`, {
      profileId: profile?.id ?? 0,
    });
    const chosen = poolBot(board, 'tabline_chosen_bot', 2, 'Claude Code session');
    const response = await board.server.api('POST', `${telegramPath}/bot`, {
      username: 'tabline_chosen_bot',
      holderSessionId: null,
    });
    expect(response.status).toBe(201);
    await waitFor(() => existsSync(seen) && readFileSync(seen, 'utf8').split('\n').length >= 3);
    const [stateDir, args] = readFileSync(seen, 'utf8').split('\n');
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', chosen.telegramBotId));
    expect(args).toBe(`--channels ${telegramChannel} --resume ${sessionId} --model opus`);
  });

  it('creates a new free bot through BotFather and tells every board the bots changed', async () => {
    const board = await boardWithBots();
    sessionOnCard(board, ['--channels', telegramChannel], claudePid);
    await waitFor(() => countTelegramBots(board.server.seed) === 1);
    const feed = await openSocket(
      `${board.server.url.replace(/^http/, 'ws')}/events?token=${board.server.token}`,
    );
    const changed = new Promise<string>((resolve) => {
      feed.once('message', (data: Buffer) => {
        resolve(data.toString('utf8'));
      });
    });
    const response = await board.server.api('POST', `${telegramPath}/bots`, {});
    expect(await changed).toBe('changed');
    expect(response.status).toBe(201);
    const { bot } = response.body as { bot: { username: string } };
    expect(response.body).toEqual({
      bot: { username: bot.username, name: 'Claude Code session', holder: { kind: 'free' } },
    });
    expect(countTelegramBots(board.server.seed)).toBe(2);
    expect(board.botFather.bots.has(bot.username)).toBe(true);
  });

  it('says how long BotFather limits new bots when it asks to wait', async () => {
    const botFather = fakeBotFather();
    botFather.busyForSeconds = 5400;
    const board = await boardWithBots({ botFather });
    sessionOnCard(board, [], claudePid);
    expect(await board.server.api('POST', `${telegramPath}/bots`, {})).toEqual({
      status: 409,
      body: {
        error: 'BotFather limits new bots for about 1 h 30 min; pick a free bot or move one',
        reason: 'bot-father-busy',
      },
    });
  });

  it('says why no new bot was made when BotFather allows no more', async () => {
    const botFather = fakeBotFather();
    botFather.botLimit = 0;
    const board = await boardWithBots({ botFather });
    sessionOnCard(board, [], claudePid);
    expect(await board.server.api('POST', `${telegramPath}/bots`, {})).toEqual({
      status: 409,
      body: { error: 'The Telegram account already has as many bots as BotFather allows' },
    });
  });
});

const spareUsernamePattern = /^tabline_[0-9a-f]{8}_bot$/;

describe('choosing the bot of a session from a paired device', () => {
  it('lets a device with full access list bots and refuses a limited device', async () => {
    const paired = await boardBehindRelay();
    const project = await paired.board.api('POST', '/api/projects', {
      path: tempFolder('tabline-bots-project-'),
    });
    recordSession(paired.board.seed, {
      id: sessionId,
      projectId: (project.body as { id: number }).id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
      claudeArgs: [],
    });
    const full = await pairDevice(paired, 'Laptop');
    const limited = await pairDevice(paired, 'Phone', {
      permissions: {
        access: 'limited',
        sees: 'selected',
        selectedSessionIds: [sessionId],
        canCreateSessions: false,
        allowedFolders: [],
        sessionLimit: null,
      },
    });
    expect((await remoteFetch(paired.relay, `${telegramPath}/bots`, full)).status).toBe(200);
    expect((await remoteFetch(paired.relay, `${telegramPath}/bots`, limited)).status).toBe(403);
    const post = (path: string, body: unknown) =>
      remoteFetch(paired.relay, path, limited, { method: 'POST', body: JSON.stringify(body) });
    expect(
      (await post(`${telegramPath}/bot`, { username: 'tabline_chosen_bot', holderSessionId: null }))
        .status,
    ).toBe(403);
    expect((await post(`${telegramPath}/bots`, {})).status).toBe(403);
  });
});

const finishedIds = [
  '2c3d4e5f-2c3d-4e5f-8a2c-3d4e5f2c3d4e',
  '3d4e5f6a-3d4e-4f6a-9b3d-4e5f6a3d4e5f',
] as const;

interface FinishedSession {
  readonly id: string;
  readonly username: string;
  readonly title: string;
  readonly idleDays: number;
  readonly cardStatus?: 'done' | 'in_progress' | null;
  readonly pid?: number;
}

async function finishedSessionWithBot(board: Board, finished: FinishedSession) {
  let cardId: number | null = null;
  if (finished.cardStatus !== null) {
    const card = await board.server.api('POST', '/api/cards', {
      projectId: board.projectId,
      title: finished.title,
    });
    cardId = (card.body as { card: { id: number } }).card.id;
  }
  recordSession(board.server.seed, {
    id: finished.id,
    projectId: board.projectId,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: cardId,
    claudePid: finished.pid ?? null,
    claudeArgs: ['--channels', telegramChannel],
  });
  if (cardId !== null) setCardStatus(board.server.seed, cardId, finished.cardStatus ?? 'done');
  if (cardId === null) {
    board.server.seed
      .prepare('UPDATE session SET title = ? WHERE id = ?')
      .run(finished.title, finished.id);
  }
  board.server.seed
    .prepare(
      `UPDATE session SET last_activity_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || ? || ' days') WHERE id = ?`,
    )
    .run(finished.idleDays, finished.id);
  const botId = String(6_100_000_000 + countTelegramBots(board.server.seed));
  const token = `${botId}:${'C'.repeat(35)}`;
  board.botFather.bots.set(finished.username, {
    botId,
    token,
    name: finished.title,
    description: '',
    about: '',
    userpic: null,
    commands: [],
  });
  const bot = addTelegramBot(board.server.seed, {
    telegramBotId: botId,
    username: finished.username,
    token,
  });
  bindTelegramBot(board.server.seed, botId, finished.id);
  markTelegramBotGreeted(board.server.seed, bot.id);
  return bot;
}

async function boardWithBusyBotFather(setup: BoardSetup = {}) {
  const botFather = fakeBotFather();
  botFather.busyForSeconds = 30;
  const board = await boardWithBots({ ...setup, botFather });
  await waitFor(() => board.botFatherCalls() > 0);
  return board;
}

const busyNotice = 'Started without a Telegram bot: BotFather asks to wait 30 seconds';

describe.skipIf(!tmuxAvailable())('taking a bot back from a finished session', () => {
  it('takes the bot of the finished session idle longest when BotFather asks to wait', async () => {
    const board = await boardWithBusyBotFather();
    const older = await finishedSessionWithBot(board, {
      id: finishedIds[0],
      username: 'tabline_old00001_bot',
      title: 'Old work',
      idleDays: 3,
    });
    await finishedSessionWithBot(board, {
      id: finishedIds[1],
      username: 'tabline_old00002_bot',
      title: 'Newer work',
      idleDays: 1,
    });
    const response = await startNewSession(board);
    expect(response).toMatchObject({
      status: 201,
      body: { telegramNotice: 'Took @tabline_old00001_bot from «Old work» (card done)' },
    });
    const { stateDir, args } = await board.launchSeen();
    expect(stateDir).toBe(join(board.home, 'telegram', 'bots', older.telegramBotId));
    expect(args).toBe(`--channels ${telegramChannel}`);
    expect(telegramBotOfSession(board.server.seed, finishedIds[0])).toBeNull();
    expect(telegramBotOfSession(board.server.seed, finishedIds[1])?.username).toBe(
      'tabline_old00002_bot',
    );
    await waitFor(() => board.sent.length === 1);
    expect(board.sent[0]?.token).toBe(older.token);
  });

  it('leaves the bot of a finished session that still runs', async () => {
    const board = await boardWithBusyBotFather({ originalArgs: ['--resume', finishedIds[0]] });
    await finishedSessionWithBot(board, {
      id: finishedIds[0],
      username: 'tabline_old00001_bot',
      title: 'Still running',
      idleDays: 3,
      pid: claudePid,
    });
    await finishedSessionWithBot(board, {
      id: finishedIds[1],
      username: 'tabline_old00002_bot',
      title: 'Stopped work',
      idleDays: 1,
    });
    const response = await startNewSession(board);
    expect(response.body).toMatchObject({
      telegramNotice: 'Took @tabline_old00002_bot from «Stopped work» (card done)',
    });
    expect(telegramBotOfSession(board.server.seed, finishedIds[0])?.username).toBe(
      'tabline_old00001_bot',
    );
  });

  it('leaves the bot of a session whose card is still open', async () => {
    const board = await boardWithBusyBotFather();
    await finishedSessionWithBot(board, {
      id: finishedIds[0],
      username: 'tabline_old00001_bot',
      title: 'Open work',
      idleDays: 3,
      cardStatus: 'in_progress',
    });
    const response = await startNewSession(board);
    expect(response.body).toMatchObject({ telegramNotice: busyNotice });
    expect((await board.launchSeen()).stateDir).toBe('');
    expect(telegramBotOfSession(board.server.seed, finishedIds[0])?.username).toBe(
      'tabline_old00001_bot',
    );
  });

  it('leaves the bot of a session without a card', async () => {
    const board = await boardWithBusyBotFather();
    await finishedSessionWithBot(board, {
      id: finishedIds[0],
      username: 'tabline_old00001_bot',
      title: 'Loose work',
      idleDays: 3,
      cardStatus: null,
    });
    const response = await startNewSession(board);
    expect(response.body).toMatchObject({ telegramNotice: busyNotice });
    expect(telegramBotOfSession(board.server.seed, finishedIds[0])?.username).toBe(
      'tabline_old00001_bot',
    );
  });

  it('gives two launches started together two different bots', async () => {
    const board = await boardWithBusyBotFather();
    for (const [index, id] of finishedIds.entries()) {
      await finishedSessionWithBot(board, {
        id,
        username: `tabline_old0000${String(index + 1)}_bot`,
        title: `Old work ${String(index + 1)}`,
        idleDays: 3 - index,
      });
    }
    const second = await board.server.api('POST', '/api/cards', {
      projectId: board.projectId,
      title: 'Second card',
    });
    const secondCardId = (second.body as { card: { id: number } }).card.id;
    const responses = await Promise.all([
      startNewSession(board),
      board.server.api('POST', `/api/cards/${String(secondCardId)}/sessions`, {}),
    ]);
    const notices = responses.map(
      (response) => (response.body as { telegramNotice?: string }).telegramNotice,
    );
    expect(notices.sort()).toEqual([
      'Took @tabline_old00001_bot from «Old work 1» (card done)',
      'Took @tabline_old00002_bot from «Old work 2» (card done)',
    ]);
  });

  it('gives the finished session a bot again when it is resumed', async () => {
    const board = await boardWithBusyBotFather();
    const taken = await finishedSessionWithBot(board, {
      id: finishedIds[0],
      username: 'tabline_old00001_bot',
      title: 'Old work',
      idleDays: 3,
    });
    await startNewSession(board);
    await board.launchSeen();
    expect(telegramBotOfSession(board.server.seed, finishedIds[0])).toBeNull();
    expect(telegramDeclined(board.server.seed, finishedIds[0])).toBe(false);
    const spare = boardBot(board, 'tabline_spare001_bot');
    expect(spare.id).not.toBe(taken.id);
    const session = getSession(board.server.seed, finishedIds[0]);
    const response = await board.server.api(
      'POST',
      `/api/cards/${String(session.cardId)}/sessions`,
      { resume: finishedIds[0] },
    );
    expect(response.status).toBe(201);
    expect(response.body).not.toHaveProperty('telegramNotice');
    expect(telegramBotOfSession(board.server.seed, finishedIds[0])?.username).toBe(
      'tabline_spare001_bot',
    );
    expect(getSession(board.server.seed, finishedIds[0]).claudeArgs).toEqual([
      '--channels',
      telegramChannel,
    ]);
  });
});
