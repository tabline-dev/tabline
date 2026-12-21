import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  addTelegramBot,
  bindTelegramBot,
  countTelegramBots,
  databasePath,
  ensureProject,
  freeTelegramBots,
  isTelegramBotReserved,
  markTelegramBotChatOpened,
  openDatabase,
  recordSession,
  releaseTelegramBotOfSession,
  type TelegramBot,
  TelegramUnreachable,
  telegramBotOfSession,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { StoredTelegramAccount } from '../../src/telegram/account-file.ts';
import type { BotFather } from '../../src/telegram/bot-father.ts';
import {
  type BotGiving,
  type BotPool,
  type BotPoolOptions,
  type BotReclaim,
  createBotPool,
} from '../../src/telegram/bot-pool.ts';
import { tempFolder } from '../temp-folder.ts';
import { waitFor } from '../tmux-harness.ts';
import { type FakeBotFather, fakeBotFather } from './fake-bot-father.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

const account: StoredTelegramAccount = {
  apiId: 12345,
  apiHash: 'hash',
  session: 'fake-session-1',
  userId: '777000123',
  username: 'ada',
  phone: '15550001111',
};

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

interface Conversations {
  count: number;
  running: number;
  mostRunning: number;
}

interface PoolSetup {
  readonly pool: BotPool;
  readonly db: DatabaseSync;
  readonly home: string;
  readonly botFather: FakeBotFather;
  readonly conversations: Conversations;
  readonly logged: unknown[];
  signedIn: boolean;
}

function poolDatabase(home: string): DatabaseSync {
  const db = openDatabase(databasePath(home));
  onTestFinished(() => {
    if (db.isOpen) db.close();
  });
  return db;
}

function poolWith(
  overrides: Partial<BotPoolOptions> = {},
  botFatherOf: (fake: FakeBotFather) => BotFather = (fake) => fake,
  home = tempFolder('tabline-bot-pool-'),
): PoolSetup {
  const db = poolDatabase(home);
  recordSession(db, {
    id: sessionId,
    projectId: ensureProject(db, '/work/app').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  const botFather = fakeBotFather();
  const conversations: Conversations = { count: 0, running: 0, mostRunning: 0 };
  const logged: unknown[] = [];
  const setup: PoolSetup = {
    db,
    home,
    botFather,
    conversations,
    logged,
    signedIn: true,
    pool: createBotPool({
      db,
      home,
      account: () => (setup.signedIn ? account : null),
      storedUserId: () => account.userId,
      withBotFather: async (work) => {
        conversations.count += 1;
        conversations.running += 1;
        conversations.mostRunning = Math.max(conversations.mostRunning, conversations.running);
        try {
          return await work(botFatherOf(botFather));
        } finally {
          conversations.running -= 1;
        }
      },
      logFailure: (error) => logged.push(error),
      ...overrides,
    }),
  };
  onTestFinished(() => setup.pool.close());
  return setup;
}

function storedBot(db: DatabaseSync, botFather: FakeBotFather, username: string): TelegramBot {
  const botId = String(6_000_000_000 + botFather.bots.size);
  const token = `${botId}:${'B'.repeat(35)}`;
  botFather.bots.set(username, {
    botId,
    token,
    name: 'Old name',
    description: '',
    about: '',
    userpic: null,
    commands: [],
  });
  return addTelegramBot(db, { telegramBotId: botId, username, token });
}

function ageRelease(db: DatabaseSync, seconds: number): void {
  db.prepare(
    `UPDATE telegram_bot SET released_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || ? || ' seconds') WHERE released_at IS NOT NULL`,
  ).run(seconds);
}

function ageReservations(db: DatabaseSync, minutes: number): void {
  db.prepare(
    `UPDATE telegram_bot SET reserved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || ? || ' minutes') WHERE reserved_at IS NOT NULL`,
  ).run(minutes);
}

function given(giving: BotGiving): { bot: TelegramBot; stateDir: string } {
  if (giving.kind !== 'given') throw new Error(`Expected a bot, got ${JSON.stringify(giving)}`);
  return giving;
}

const creations = (botFather: FakeBotFather) =>
  botFather.calls.filter((call) => call.startsWith('createBot')).length;

describe('giving a bot to a launch', () => {
  it('creates a bot named after the session when none is free and writes its folder', async () => {
    const { pool, home, botFather } = poolWith();
    const { bot, stateDir } = given(await pool.reserveForLaunch('tabline-00000001', 'tracker'));
    expect(bot.username).toMatch(/^tabline_[0-9a-f]{8}_bot$/);
    expect(botFather.bots.get(bot.username)?.name).toBe('tracker');
    expect(botFather.calls[0]).toBe(`createBot ${bot.username}`);
    expect(botFather.calls.every((call) => call.startsWith('createBot'))).toBe(true);
    expect(stateDir).toBe(join(home, 'telegram', 'bots', bot.telegramBotId));
    expect(readFileSync(join(stateDir, '.env'), 'utf8')).toBe(`TELEGRAM_BOT_TOKEN=${bot.token}`);
    expect(readFileSync(join(stateDir, 'access.json'), 'utf8')).toBe(
      '{"dmPolicy":"allowlist","allowFrom":["777000123"],"groups":{}}',
    );
  });

  it('records the launch the bot is reserved for', async () => {
    const { pool, db } = poolWith();
    const { bot } = given(await pool.reserveForLaunch('tabline-00000001', 'tracker'));
    const stored = db.prepare('SELECT reserved_for FROM telegram_bot WHERE id = ?').get(bot.id);
    expect(stored?.['reserved_for']).toBe('tabline-00000001');
  });

  it('cuts the bot name to the 64 characters Telegram allows', async () => {
    const { pool, botFather } = poolWith();
    const { bot } = given(await pool.reserveForLaunch('tabline-00000001', 'x'.repeat(80)));
    expect(botFather.bots.get(bot.username)?.name).toBe('x'.repeat(64));
  });

  it('takes a released bot before creating one and renames it for the session', async () => {
    const { pool, db, botFather } = poolWith();
    const old = storedBot(db, botFather, 'tabline_00000001_bot');
    bindTelegramBot(db, old.telegramBotId, sessionId);
    releaseTelegramBotOfSession(db, sessionId);
    ageRelease(db, 31);
    const { bot } = given(await pool.reserveForLaunch('tabline-00000001', 'tracker'));
    expect(bot.id).toBe(old.id);
    expect(botFather.calls[0]).toBe('setName tabline_00000001_bot');
    expect(botFather.bots.get('tabline_00000001_bot')?.name).toBe('tracker');
  });

  it('does not hand out a bot released less than 30 seconds ago', async () => {
    const { pool, db, botFather } = poolWith();
    const old = storedBot(db, botFather, 'tabline_00000001_bot');
    bindTelegramBot(db, old.telegramBotId, sessionId);
    releaseTelegramBotOfSession(db, sessionId);
    const { bot } = given(await pool.reserveForLaunch('tabline-00000001', 'tracker'));
    expect(bot.id).not.toBe(old.id);
  });

  it('does not give a reserved bot to a second launch', async () => {
    const { pool, db, botFather } = poolWith();
    storedBot(db, botFather, 'tabline_00000001_bot');
    const first = given(await pool.reserveForLaunch('tabline-00000001', 'one'));
    const second = given(await pool.reserveForLaunch('tabline-00000002', 'two'));
    expect(second.bot.id).not.toBe(first.bot.id);
  });

  it('keeps a reservation across a board restart', async () => {
    const home = tempFolder('tabline-bot-pool-');
    const before = poolWith({}, (fake) => fake, home);
    storedBot(before.db, before.botFather, 'tabline_00000001_bot');
    const first = given(await before.pool.reserveForLaunch('tabline-00000001', 'one'));
    await before.pool.close();
    const after = createBotPool({
      db: before.db,
      home,
      account: () => account,
      storedUserId: () => account.userId,
      withBotFather: (work) => work(before.botFather),
      logFailure: () => undefined,
    });
    onTestFinished(() => after.close());
    expect(given(await after.reserveForLaunch('tabline-00000002', 'two')).bot.id).not.toBe(
      first.bot.id,
    );
  });

  it('frees a reservation that is cancelled', async () => {
    const { pool, db, botFather } = poolWith();
    storedBot(db, botFather, 'tabline_00000001_bot');
    const first = given(await pool.reserveForLaunch('tabline-00000001', 'one'));
    pool.cancelReservation(first.bot);
    expect(given(await pool.reserveForLaunch('tabline-00000002', 'two')).bot.id).toBe(first.bot.id);
  });

  it('frees a reservation that no session bound within 30 minutes', async () => {
    const { pool, db, botFather } = poolWith();
    storedBot(db, botFather, 'tabline_00000001_bot');
    const first = given(await pool.reserveForLaunch('tabline-00000001', 'one'));
    await pool.settled();
    db.prepare('DELETE FROM telegram_bot WHERE id != ?').run(first.bot.id);
    ageReservations(db, 31);
    expect(given(await pool.reserveForLaunch('tabline-00000002', 'two')).bot.id).toBe(first.bot.id);
  });

  it('launches without waiting for a rename that takes too long', async () => {
    const { pool, db, botFather } = poolWith(
      { waits: { createMs: 60_000, renameMs: 50, limitBackoffMs: 600_000 } },
      (fake) => ({ ...fake, setName: () => never() }),
    );
    storedBot(db, botFather, 'tabline_00000001_bot');
    const started = Date.now();
    given(await pool.reserveForLaunch('tabline-00000001', 'one'));
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('launches when the rename fails', async () => {
    const { pool, db, botFather } = poolWith({}, (fake) => ({
      ...fake,
      setName: () => Promise.reject(new Error('rename failed')),
    }));
    const old = storedBot(db, botFather, 'tabline_00000001_bot');
    expect(given(await pool.reserveForLaunch('tabline-00000001', 'one')).bot.id).toBe(old.id);
  });

  it('picks a new username when BotFather says the username is taken', async () => {
    const names = ['tabline_aaaaaaaa_bot', 'tabline_bbbbbbbb_bot'];
    const { pool, db, botFather } = poolWith({ newUsername: () => names.shift() ?? 'x' });
    storedBot(db, botFather, 'tabline_aaaaaaaa_bot');
    db.prepare('UPDATE telegram_bot SET session_id = ?').run(sessionId);
    const { bot } = given(await pool.reserveForLaunch('tabline-00000001', 'one'));
    expect(bot.username).toBe('tabline_bbbbbbbb_bot');
  });

  it('gives up after three usernames in a row are taken', async () => {
    const { pool, db, botFather } = poolWith({ newUsername: () => 'tabline_aaaaaaaa_bot' });
    storedBot(db, botFather, 'tabline_aaaaaaaa_bot');
    db.prepare('UPDATE telegram_bot SET session_id = ?').run(sessionId);
    expect(await pool.reserveForLaunch('tabline-00000001', 'one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: BotFather refused to create one',
    });
    expect(creations(botFather)).toBe(4);
  });

  it('says why when the account already has as many bots as BotFather allows', async () => {
    const { pool, botFather } = poolWith();
    botFather.botLimit = 0;
    expect(await pool.reserveForLaunch('tabline-00000001', 'one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: the account already has 20 bots',
    });
  });

  it('says why when BotFather asks to wait', async () => {
    const { pool, botFather } = poolWith();
    botFather.busyForSeconds = 42;
    expect(await pool.reserveForLaunch('tabline-00000001', 'one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: BotFather asks to wait 42 seconds',
    });
  });

  it('says Telegram is out of reach in the words the account chose', async () => {
    const message = 'Could not reach Telegram through the proxy http://127.0.0.1:10808.';
    const { pool } = poolWith({
      withBotFather: () => Promise.reject(new TelegramUnreachable(message)),
    });
    expect(await pool.reserveForLaunch('tabline-00000001', 'one')).toEqual({
      kind: 'failed',
      notice: `Started without a Telegram bot: ${message}`,
    });
  });

  it('stops waiting for a new bot after the creation wait', async () => {
    const { pool } = poolWith(
      { waits: { createMs: 2000, renameMs: 15_000, limitBackoffMs: 600_000 } },
      (fake) => ({ ...fake, createBot: () => never() }),
    );
    expect(await pool.reserveForLaunch('tabline-00000001', 'one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: BotFather did not create one within 2 seconds',
    });
  });

  it('gives no bot and says nothing when the account is not ready', async () => {
    const setup = poolWith();
    setup.signedIn = false;
    expect(await setup.pool.reserveForLaunch('tabline-00000001', 'one')).toEqual({ kind: 'none' });
    expect(setup.conversations.count).toBe(0);
  });

  it('says the account signed out when it signs out while a bot is created', async () => {
    const setup = poolWith({
      withBotFather: () => {
        setup.signedIn = false;
        return Promise.reject(new Error('unreachable'));
      },
    });
    expect(await setup.pool.reserveForLaunch('tabline-00000001', 'one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: the Telegram account is signed out',
    });
  });

  it('lets two launches with no free bot each get a new one', async () => {
    const { pool } = poolWith();
    const [first, second] = await Promise.all([
      pool.reserveForLaunch('tabline-00000001', 'one'),
      pool.reserveForLaunch('tabline-00000002', 'two'),
    ]);
    expect(given(first).bot.id).not.toBe(given(second).bot.id);
  });
});

describe('backing off BotFather', () => {
  it('does not ask BotFather again before the wait it asked for has passed', async () => {
    let clock = 1_000_000;
    const { pool, botFather, logged } = poolWith({ now: () => clock });
    botFather.busyForSeconds = 42;
    await pool.reserveForLaunch('tabline-00000001', 'one');
    clock += 12_000;
    expect(await pool.reserveForLaunch('tabline-00000002', 'two')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: BotFather asks to wait 30 seconds',
    });
    pool.keepSpare();
    await pool.settled();
    expect(creations(botFather)).toBe(1);
    expect(logged).toHaveLength(1);
    botFather.busyForSeconds = null;
    clock += 31_000;
    given(await pool.reserveForLaunch('tabline-00000003', 'three'));
  });

  it('does not try to create spares again and again once the account is full', async () => {
    const { pool, db, botFather, logged } = poolWith();
    botFather.botLimit = 1;
    storedBot(db, botFather, 'tabline_00000001_bot');
    given(await pool.reserveForLaunch('tabline-00000001', 'one'));
    await pool.settled();
    pool.keepSpare();
    pool.keepSpare();
    await pool.settled();
    expect(creations(botFather)).toBe(1);
    expect(logged).toHaveLength(1);
    expect(await pool.reserveForLaunch('tabline-00000002', 'two')).toMatchObject({
      notice: 'Started without a Telegram bot: the account already has 20 bots',
    });
    expect(creations(botFather)).toBe(1);
  });

  it('tries again once the number of bots changes after the account was full', async () => {
    const { pool, db, botFather } = poolWith();
    botFather.botLimit = 0;
    await pool.reserveForLaunch('tabline-00000001', 'one');
    botFather.botLimit = 20;
    storedBot(db, botFather, 'tabline_00000009_bot');
    db.prepare('UPDATE telegram_bot SET session_id = ?').run(sessionId);
    given(await pool.reserveForLaunch('tabline-00000002', 'two'));
  });
});

describe('the BotFather queue', () => {
  it('keeps the longer wait when BotFather says to slow down while the account is full', async () => {
    let clock = 1_000_000;
    const { pool, db, botFather } = poolWith({ now: () => clock });
    botFather.botLimit = 0;
    await pool.reserveForLaunch('tabline-00000001', 'one');
    const bot = storedBot(db, botFather, 'tabline_00000001_bot');
    db.prepare('UPDATE telegram_bot SET session_id = ? WHERE id = ?').run(sessionId, bot.id);
    botFather.busyForSeconds = 5;
    await pool.runBotFather((father) => father.setName(bot.username, 'x')).catch(() => undefined);
    botFather.busyForSeconds = null;
    clock += 6000;
    db.prepare('DELETE FROM telegram_bot WHERE id = ?').run(bot.id);
    expect(await pool.reserveForLaunch('tabline-00000002', 'two')).toMatchObject({
      notice: 'Started without a Telegram bot: the account already has 20 bots',
    });
    expect(creations(botFather)).toBe(1);
  });

  it('treats a busy reply without a wait as a wait of one second', async () => {
    const { pool, db, botFather } = poolWith();
    const bot = storedBot(db, botFather, 'tabline_00000001_bot');
    botFather.busyForSeconds = 0;
    await pool.runBotFather((father) => father.setName(bot.username, 'x')).catch(() => undefined);
    expect(pool.busyUntil()).not.toBeNull();
  });

  it('runs an urgent conversation before the ones still waiting their turn', async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const { pool } = poolWith({
      withBotFather: async (work) => work(fakeBotFather()),
    });
    const first = pool.runBotFather(async () => {
      order.push('first');
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    const second = pool.runBotFather(() => {
      order.push('in turn');
      return Promise.resolve();
    });
    const urgent = pool.runBotFather(() => {
      order.push('urgent');
      return Promise.resolve();
    }, 'urgent');
    release();
    await Promise.all([first, second, urgent]);
    expect(order).toEqual(['first', 'urgent', 'in turn']);
  });
});

describe('giving a bot to a known session', () => {
  it('binds the bot to the session at once', async () => {
    const { pool, db } = poolWith();
    const { bot } = given(await pool.giveToSession(sessionId, 'tracker'));
    expect(telegramBotOfSession(db, sessionId)?.id).toBe(bot.id);
  });

  it('finds the folder of the session bot again for a resume', async () => {
    const { pool } = poolWith();
    const { stateDir } = given(await pool.giveToSession(sessionId, 'tracker'));
    expect(pool.stateDirOfSession(sessionId)).toBe(stateDir);
    expect(existsSync(join(stateDir, '.env'))).toBe(true);
  });

  it('finds no folder for a session without a bot', () => {
    const { pool } = poolWith();
    expect(pool.stateDirOfSession(sessionId)).toBeNull();
  });
});

describe('the spare bot', () => {
  it('keeps one free bot ready', async () => {
    const { pool, db } = poolWith();
    pool.keepSpare();
    await waitFor(() => countTelegramBots(db) === 1);
    pool.keepSpare();
    await pool.settled();
    expect(countTelegramBots(db)).toBe(1);
    expect(freeTelegramBots(db)).toHaveLength(1);
  });

  it('creates the next spare after a bot is given out', async () => {
    const { pool, db, botFather } = poolWith();
    const reserved = storedBot(db, botFather, 'tabline_00000001_bot');
    given(await pool.reserveForLaunch('tabline-00000001', 'one'));
    await pool.settled();
    expect(countTelegramBots(db)).toBe(2);
    expect(freeTelegramBots(db).map((bot) => bot.id)).not.toContain(reserved.id);
    expect(freeTelegramBots(db)).toHaveLength(1);
  });

  it('creates no spare while the account is not ready', async () => {
    const setup = poolWith();
    setup.signedIn = false;
    setup.pool.keepSpare();
    await setup.pool.settled();
    expect(countTelegramBots(setup.db)).toBe(0);
  });

  it('lets a launch that finds no free bot take the spare being created', async () => {
    const { pool, db, botFather } = poolWith();
    pool.keepSpare();
    await Promise.resolve();
    const { bot } = given(await pool.reserveForLaunch('tabline-00000001', 'one'));
    await pool.settled();
    expect(botFather.bots.get(bot.username)?.name).toBe('one');
    expect(countTelegramBots(db)).toBe(2);
  });

  it('talks to BotFather one conversation at a time', async () => {
    const { pool, db, botFather, conversations } = poolWith();
    storedBot(db, botFather, 'tabline_00000001_bot');
    storedBot(db, botFather, 'tabline_00000002_bot');
    await Promise.all([
      pool.reserveForLaunch('tabline-00000001', 'one'),
      pool.reserveForLaunch('tabline-00000002', 'two'),
      pool.reserveForLaunch('tabline-00000003', 'three'),
    ]);
    await pool.settled();
    expect(conversations.mostRunning).toBe(1);
  });

  it('keeps a bot BotFather created while the board was closing', async () => {
    let creating = false;
    let finishCreation: () => void = () => undefined;
    const { pool, db } = poolWith({}, (fake) => ({
      ...fake,
      createBot: async (name, username) => {
        creating = true;
        await new Promise<void>((resolve) => {
          finishCreation = resolve;
        });
        return fake.createBot(name, username);
      },
    }));
    pool.keepSpare();
    await waitFor(() => creating);
    const closing = pool.close();
    finishCreation();
    await closing;
    expect(countTelegramBots(db)).toBe(1);
  });
});

describe('opening the chats of bots', () => {
  function openedWith(opened: string[]) {
    return {
      openChat: (bot: TelegramBot) => {
        opened.push(bot.username);
        return Promise.resolve();
      },
    };
  }

  it('opens the chat of a new bot before it is given to a launch', async () => {
    const opened: string[] = [];
    const { pool } = poolWith(openedWith(opened));
    const { bot } = given(await pool.reserveForLaunch('tabline-00000001', 'tracker'));
    expect(opened[0]).toBe(bot.username);
  });

  it('opens the chat of a stored bot once the bot is bound to the session', async () => {
    const opened: string[] = [];
    let boundWhenOpened = false;
    const { pool, db, botFather } = poolWith({
      openChat: (bot) => {
        opened.push(bot.username);
        boundWhenOpened = telegramBotOfSession(db, sessionId) !== null;
        return Promise.resolve();
      },
    });
    const stored = storedBot(db, botFather, 'tabline_00000001_bot');
    const { bot } = given(await pool.giveToSession(sessionId, 'tracker'));
    await pool.settled();
    expect(bot.id).toBe(stored.id);
    expect(opened).toEqual(['tabline_00000001_bot']);
    expect(boundWhenOpened).toBe(true);
  });

  it('gives a bot to a session without waiting for its chat to open', async () => {
    const opening = Promise.withResolvers<undefined>();
    const { pool, db, botFather } = poolWith({ openChat: () => opening.promise });
    const stored = storedBot(db, botFather, 'tabline_00000001_bot');
    const giving = await pool.giveToSession(sessionId, 'tracker');
    expect(giving).toMatchObject({ kind: 'given', bot: { id: stored.id } });
    expect(existsSync(join(given(giving).stateDir, '.env'))).toBe(true);
    opening.resolve(undefined);
    await pool.settled();
  });

  it('gives a bot to a session without waiting for BotFather to rename it', async () => {
    const renaming = Promise.withResolvers<undefined>();
    const { pool, db, botFather } = poolWith({}, (fake) => ({
      ...fake,
      setName: async (username, name) => {
        await renaming.promise;
        await fake.setName(username, name);
      },
    }));
    storedBot(db, botFather, 'tabline_00000001_bot');
    const giving = await pool.giveToSession(sessionId, 'tracker');
    expect(giving.kind).toBe('given');
    expect(botFather.bots.get('tabline_00000001_bot')?.name).toBe('Old name');
    renaming.resolve(undefined);
    await pool.settled();
    expect(botFather.bots.get('tabline_00000001_bot')?.name).toBe('tracker');
  });

  it('tells the session when the chat of its bot has opened', async () => {
    const opening = Promise.withResolvers<undefined>();
    const { pool, db, botFather } = poolWith({ openChat: () => opening.promise });
    storedBot(db, botFather, 'tabline_00000001_bot');
    const giving = await pool.giveToSession(sessionId, 'tracker');
    if (giving.kind !== 'given') throw new Error('no bot');
    let chatOpened = false;
    void giving.chatOpened.then(() => {
      chatOpened = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(chatOpened).toBe(false);
    opening.resolve(undefined);
    await waitFor(() => chatOpened);
  });

  it('waits for the chat of a bot given to a session before it is settled', async () => {
    const opening = Promise.withResolvers<undefined>();
    let opened = false;
    const { pool, db, botFather } = poolWith({
      openChat: async () => {
        await opening.promise;
        opened = true;
      },
    });
    storedBot(db, botFather, 'tabline_00000001_bot');
    given(await pool.giveToSession(sessionId, 'tracker'));
    const settling = pool.settled();
    opening.resolve(undefined);
    await settling;
    expect(opened).toBe(true);
  });

  it('gives a bot to a session and logs the failure when opening its chat fails', async () => {
    const { pool, db, botFather, logged } = poolWith({
      openChat: () => Promise.reject(new Error('Telegram is away')),
    });
    const stored = storedBot(db, botFather, 'tabline_00000001_bot');
    const { bot } = given(await pool.giveToSession(sessionId, 'tracker'));
    await pool.settled();
    expect(bot.id).toBe(stored.id);
    expect(logged).toContainEqual(new Error('Telegram is away'));
  });

  it('never presses Start in a spare bot, only in the one a launch takes', async () => {
    const opened: string[] = [];
    const { pool, db } = poolWith(openedWith(opened));
    pool.keepSpare();
    await pool.settled();
    const [spare] = freeTelegramBots(db);
    expect(spare).toBeDefined();
    expect(opened).toEqual([]);
    const { bot } = given(await pool.reserveForLaunch('tabline-00000001', 'tracker'));
    await pool.settled();
    expect(bot.id).toBe(spare?.id);
    expect(freeTelegramBots(db)).toHaveLength(1);
    expect(opened).toEqual([bot.username]);
  });

  it('leaves the chat of a bot a session is using alone', async () => {
    const opened: string[] = [];
    const { pool, db, botFather } = poolWith(openedWith(opened));
    const used = storedBot(db, botFather, 'tabline_00000001_bot');
    bindTelegramBot(db, used.telegramBotId, sessionId);
    given(await pool.reserveForLaunch('tabline-00000001', 'tracker'));
    await pool.settled();
    expect(opened).not.toContain(used.username);
  });

  it('gives the bot out when opening its chat fails', async () => {
    const { pool, db, botFather, logged } = poolWith({
      openChat: () => Promise.reject(new Error('Telegram is away')),
    });
    const stored = storedBot(db, botFather, 'tabline_00000001_bot');
    const { bot } = given(await pool.reserveForLaunch('tabline-00000001', 'tracker'));
    expect(bot.id).toBe(stored.id);
    expect(logged).toContainEqual(new Error('Telegram is away'));
  });
});

describe('reporting the stages of giving a bot to a launch', () => {
  it('reports BotFather and then the bot chat while it creates a bot', async () => {
    const { pool } = poolWith();
    const stages: string[] = [];
    given(
      await pool.reserveForLaunch('tabline-00000001', 'tracker', (stage) => stages.push(stage)),
    );
    expect(stages).toEqual(['telegram', 'bot-father', 'bot-chat']);
  });

  it('reports only the bot chat for a stored bot whose chat was never opened', async () => {
    const { pool, db, botFather } = poolWith();
    storedBot(db, botFather, 'tabline_00000001_bot');
    const stages: string[] = [];
    given(
      await pool.reserveForLaunch('tabline-00000001', 'tracker', (stage) => stages.push(stage)),
    );
    expect(stages).toEqual(['telegram', 'bot-chat']);
  });

  it('reports only the Telegram stage for a stored bot whose chat is already open', async () => {
    const { pool, db, botFather } = poolWith();
    markTelegramBotChatOpened(db, storedBot(db, botFather, 'tabline_00000001_bot').id);
    const stages: string[] = [];
    given(
      await pool.reserveForLaunch('tabline-00000001', 'tracker', (stage) => stages.push(stage)),
    );
    expect(stages).toEqual(['telegram']);
  });

  it('reports BotFather once for a launch that waits out a creation another launch took', async () => {
    const { pool } = poolWith();
    const firstStages: string[] = [];
    const secondStages: string[] = [];
    await Promise.all([
      pool.reserveForLaunch('tabline-00000001', 'one', (stage) => firstStages.push(stage)),
      pool.reserveForLaunch('tabline-00000002', 'two', (stage) => secondStages.push(stage)),
    ]);
    expect(firstStages).toEqual(['telegram', 'bot-father', 'bot-chat']);
    expect(secondStages).toEqual(['telegram', 'bot-father', 'bot-chat']);
  });

  it('reports nothing when the account is not ready to give bots', async () => {
    const setup = poolWith();
    setup.signedIn = false;
    const stages: string[] = [];
    await setup.pool.reserveForLaunch('tabline-00000001', 'tracker', (stage) => stages.push(stage));
    expect(stages).toEqual([]);
  });
});

const finishedSessionId = '5e6f7a8b-5e6f-4a7b-8c9d-5e6f7a8b9c0d';

function finishedSessionHolding(setup: PoolSetup, username: string): TelegramBot {
  recordSession(setup.db, {
    id: finishedSessionId,
    projectId: ensureProject(setup.db, '/work/old').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  const bot = storedBot(setup.db, setup.botFather, username);
  bindTelegramBot(setup.db, bot.telegramBotId, finishedSessionId);
  return bot;
}

function takingFrom(setup: () => PoolSetup, requesters: (string | null)[]): BotReclaim {
  return async (requesterSessionId, claim) => {
    requesters.push(requesterSessionId);
    await Promise.resolve();
    const { db } = setup();
    const bot = releaseTelegramBotOfSession(db, finishedSessionId);
    if (bot === null) return null;
    claim(bot);
    return { bot, holderName: 'Old work' };
  };
}

describe('taking a bot back from a finished session', () => {
  it('takes the bot of a finished session when BotFather asks to wait', async () => {
    const requesters: (string | null)[] = [];
    const setup: PoolSetup = poolWith({ reclaim: takingFrom(() => setup, requesters) });
    const held = finishedSessionHolding(setup, 'tabline_00000001_bot');
    setup.botFather.busyForSeconds = 42;
    const giving = await setup.pool.reserveForLaunch('tabline-00000001', 'tracker');
    expect(giving).toMatchObject({
      kind: 'given',
      bot: { id: held.id },
      notice: 'Took @tabline_00000001_bot from «Old work» (card done)',
    });
    expect(requesters).toEqual([null]);
    expect(isTelegramBotReserved(setup.db, held.id)).toBe(true);
    expect(telegramBotOfSession(setup.db, finishedSessionId)).toBeNull();
  });

  it('takes the bot of a finished session when BotFather fails to create one', async () => {
    const requesters: (string | null)[] = [];
    const setup: PoolSetup = poolWith({
      reclaim: takingFrom(() => setup, requesters),
      withBotFather: () => Promise.reject(new TelegramUnreachable('Telegram is out of reach')),
    });
    const held = finishedSessionHolding(setup, 'tabline_00000001_bot');
    const giving = await setup.pool.giveToSession(sessionId, 'tracker');
    expect(given(giving).bot.id).toBe(held.id);
    expect(telegramBotOfSession(setup.db, sessionId)?.id).toBe(held.id);
    expect(requesters).toEqual([sessionId]);
  });

  it('takes a bot from a finished session without asking BotFather while its wait lasts', async () => {
    const requesters: (string | null)[] = [];
    let clock = 1_000_000;
    const setup: PoolSetup = poolWith({
      now: () => clock,
      reclaim: takingFrom(() => setup, requesters),
    });
    setup.botFather.busyForSeconds = 42;
    expect(await setup.pool.reserveForLaunch('tabline-00000001', 'one')).toMatchObject({
      kind: 'failed',
    });
    const asked = creations(setup.botFather);
    finishedSessionHolding(setup, 'tabline_00000001_bot');
    clock += 10_000;
    given(await setup.pool.reserveForLaunch('tabline-00000002', 'two'));
    expect(creations(setup.botFather)).toBe(asked);
  });

  it('starts without a bot as before when no finished session can give one', async () => {
    const setup: PoolSetup = poolWith({ reclaim: () => Promise.resolve(null) });
    setup.botFather.busyForSeconds = 42;
    expect(await setup.pool.reserveForLaunch('tabline-00000001', 'one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: BotFather asks to wait 42 seconds',
    });
  });

  it('looks for a bot to take back for one launch at a time', async () => {
    let looking = 0;
    let mostLooking = 0;
    const requesters: (string | null)[] = [];
    const setup: PoolSetup = poolWith({
      reclaim: async (requester, claim) => {
        looking += 1;
        mostLooking = Math.max(mostLooking, looking);
        try {
          return await takingFrom(() => setup, requesters)(requester, claim);
        } finally {
          looking -= 1;
        }
      },
    });
    finishedSessionHolding(setup, 'tabline_00000001_bot');
    setup.botFather.busyForSeconds = 42;
    const [first, second] = await Promise.all([
      setup.pool.reserveForLaunch('tabline-00000001', 'one'),
      setup.pool.reserveForLaunch('tabline-00000002', 'two'),
    ]);
    expect(mostLooking).toBe(1);
    expect([first.kind, second.kind].sort()).toEqual(['failed', 'given']);
  });
});
