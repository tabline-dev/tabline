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
  openDatabase,
  recordSession,
  releaseTelegramBotOfSession,
  type TelegramBot,
  telegramBotOfSession,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { StoredTelegramAccount } from '../../src/telegram/account-file.ts';
import type { BotFather } from '../../src/telegram/bot-father.ts';
import {
  type BotGiving,
  type BotPool,
  type BotPoolOptions,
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

interface PoolSetup {
  readonly pool: BotPool;
  readonly db: DatabaseSync;
  readonly home: string;
  readonly botFather: FakeBotFather;
  readonly opened: { count: number; open: number; mostOpen: number };
  signedIn: boolean;
}

function poolWith(
  overrides: Partial<BotPoolOptions> = {},
  botFatherOf: (fake: FakeBotFather) => BotFather = (fake) => fake,
): PoolSetup {
  const home = tempFolder('trk-bot-pool-');
  const db = openDatabase(databasePath(home));
  onTestFinished(() => {
    db.close();
  });
  recordSession(db, {
    id: sessionId,
    projectId: ensureProject(db, '/work/app').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  const botFather = fakeBotFather();
  const opened = { count: 0, open: 0, mostOpen: 0 };
  const setup: PoolSetup = {
    db,
    home,
    botFather,
    opened,
    signedIn: true,
    pool: createBotPool({
      db,
      home,
      account: () => Promise.resolve(setup.signedIn ? account : null),
      storedUserId: () => account.userId,
      openBotFather: () => {
        opened.count += 1;
        opened.open += 1;
        opened.mostOpen = Math.max(opened.mostOpen, opened.open);
        return Promise.resolve({
          botFather: botFatherOf(botFather),
          close: () => {
            opened.open -= 1;
            return Promise.resolve();
          },
        });
      },
      logFailure: () => undefined,
      ...overrides,
    }),
  };
  onTestFinished(() => setup.pool.close());
  return setup;
}

function storedBot(db: DatabaseSync, botFather: FakeBotFather, username: string): TelegramBot {
  botFather.bots.set(username, {
    botId: String(6_000_000_000 + botFather.bots.size),
    token: `${String(6_000_000_000 + botFather.bots.size)}:${'B'.repeat(35)}`,
    name: 'Old name',
    description: '',
    about: '',
    userpic: null,
    commands: [],
  });
  const profile = botFather.bots.get(username);
  if (profile === undefined) throw new Error('unreachable');
  return addTelegramBot(db, { telegramBotId: profile.botId, username, token: profile.token });
}

function given(giving: BotGiving): { bot: TelegramBot; stateDir: string } {
  if (giving.kind !== 'given') throw new Error(`Expected a bot, got ${JSON.stringify(giving)}`);
  return giving;
}

describe('giving a bot to a launch', () => {
  it('creates a bot named after the session when none is free and writes its folder', async () => {
    const { pool, home, botFather, db } = poolWith();
    const { bot, stateDir } = given(await pool.reserveForLaunch('tracker'));
    expect(bot.username).toMatch(/^trk_[0-9a-f]{8}_bot$/);
    expect(botFather.bots.get(bot.username)?.name).toBe('tracker');
    expect(botFather.calls).toEqual([`createBot ${bot.username}`]);
    expect(stateDir).toBe(join(home, 'telegram', 'bots', bot.telegramBotId));
    expect(readFileSync(join(stateDir, '.env'), 'utf8')).toBe(`TELEGRAM_BOT_TOKEN=${bot.token}`);
    expect(readFileSync(join(stateDir, 'access.json'), 'utf8')).toBe(
      '{"dmPolicy":"allowlist","allowFrom":["777000123"],"groups":{}}',
    );
    expect(countTelegramBots(db)).toBeGreaterThanOrEqual(1);
  });

  it('cuts the bot name to the 64 characters Telegram allows', async () => {
    const { pool, botFather } = poolWith();
    const { bot } = given(await pool.reserveForLaunch('x'.repeat(80)));
    expect(botFather.bots.get(bot.username)?.name).toBe('x'.repeat(64));
  });

  it('takes a released bot before creating one and renames it for the session', async () => {
    const { pool, db, botFather } = poolWith();
    const old = storedBot(db, botFather, 'trk_00000001_bot');
    bindTelegramBot(db, old.telegramBotId, sessionId);
    releaseTelegramBotOfSession(db, sessionId);
    const { bot } = given(await pool.reserveForLaunch('tracker'));
    expect(bot.id).toBe(old.id);
    expect(botFather.calls[0]).toBe('setName trk_00000001_bot');
    expect(botFather.bots.get('trk_00000001_bot')?.name).toBe('tracker');
  });

  it('does not give a reserved bot to a second launch', async () => {
    const { pool, db, botFather } = poolWith();
    storedBot(db, botFather, 'trk_00000001_bot');
    const first = given(await pool.reserveForLaunch('one'));
    const second = given(await pool.reserveForLaunch('two'));
    expect(second.bot.id).not.toBe(first.bot.id);
  });

  it('frees a reservation that is cancelled', async () => {
    const { pool, db, botFather } = poolWith();
    storedBot(db, botFather, 'trk_00000001_bot');
    const first = given(await pool.reserveForLaunch('one'));
    pool.cancelReservation(first.bot);
    expect(given(await pool.reserveForLaunch('two')).bot.id).toBe(first.bot.id);
  });

  it('frees a reservation that no session bound in time', async () => {
    let clock = 1_000_000;
    const { pool, db, botFather } = poolWith({
      now: () => clock,
      waits: { createMs: 60_000, renameMs: 15_000, reservationMs: 1000 },
    });
    storedBot(db, botFather, 'trk_00000001_bot');
    const first = given(await pool.reserveForLaunch('one'));
    clock += 1001;
    expect(given(await pool.reserveForLaunch('two')).bot.id).toBe(first.bot.id);
  });

  it('launches without waiting for a rename that takes too long', async () => {
    const { pool, db, botFather } = poolWith(
      { waits: { createMs: 60_000, renameMs: 50, reservationMs: 600_000 } },
      (fake) => ({ ...fake, setName: () => never() }),
    );
    storedBot(db, botFather, 'trk_00000001_bot');
    const started = Date.now();
    given(await pool.reserveForLaunch('one'));
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('launches when the rename fails', async () => {
    const { pool, db, botFather } = poolWith({}, (fake) => ({
      ...fake,
      setName: () => Promise.reject(new Error('rename failed')),
    }));
    const old = storedBot(db, botFather, 'trk_00000001_bot');
    expect(given(await pool.reserveForLaunch('one')).bot.id).toBe(old.id);
  });

  it('picks a new username when BotFather says the username is taken', async () => {
    const names = ['trk_aaaaaaaa_bot', 'trk_bbbbbbbb_bot'];
    const { pool, db, botFather } = poolWith({ newUsername: () => names.shift() ?? 'x' });
    storedBot(db, botFather, 'trk_aaaaaaaa_bot');
    db.prepare('UPDATE telegram_bot SET session_id = ?').run(sessionId);
    const { bot } = given(await pool.reserveForLaunch('one'));
    expect(bot.username).toBe('trk_bbbbbbbb_bot');
  });

  it('gives up after three usernames in a row are taken', async () => {
    const { pool, db, botFather } = poolWith({ newUsername: () => 'trk_aaaaaaaa_bot' });
    storedBot(db, botFather, 'trk_aaaaaaaa_bot');
    db.prepare('UPDATE telegram_bot SET session_id = ?').run(sessionId);
    expect(await pool.reserveForLaunch('one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: BotFather refused to create one',
    });
    expect(botFather.calls.filter((call) => call.startsWith('createBot'))).toHaveLength(4);
  });

  it('says why when the account already has as many bots as BotFather allows', async () => {
    const { pool, botFather } = poolWith();
    botFather.botLimit = 0;
    expect(await pool.reserveForLaunch('one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: the account already has 20 bots',
    });
  });

  it('says why when BotFather asks to wait', async () => {
    const { pool, botFather } = poolWith();
    botFather.busyForSeconds = 42;
    expect(await pool.reserveForLaunch('one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: BotFather asks to wait 42 seconds',
    });
  });

  it('stops waiting for a new bot after the creation wait', async () => {
    const { pool } = poolWith(
      { waits: { createMs: 2000, renameMs: 15_000, reservationMs: 600_000 } },
      (fake) => ({ ...fake, createBot: () => never() }),
    );
    expect(await pool.reserveForLaunch('one')).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: BotFather did not create one within 2 seconds',
    });
  });

  it('gives no bot and says nothing when the account is not ready', async () => {
    const setup = poolWith();
    setup.signedIn = false;
    expect(await setup.pool.reserveForLaunch('one')).toEqual({ kind: 'none' });
    expect(setup.opened.count).toBe(0);
  });

  it('says the account signed out when it signs out while a bot is created', async () => {
    const setup = poolWith({
      openBotFather: () => {
        setup.signedIn = false;
        return Promise.reject(new Error('unreachable'));
      },
    });
    const giving = setup.pool.reserveForLaunch('one');
    expect(await giving).toEqual({
      kind: 'failed',
      notice: 'Started without a Telegram bot: the Telegram account is signed out',
    });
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
    storedBot(db, botFather, 'trk_00000001_bot');
    given(await pool.reserveForLaunch('one'));
    await waitFor(() => countTelegramBots(db) === 2);
    await pool.settled();
    expect(countTelegramBots(db)).toBe(2);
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
    const { bot } = given(await pool.reserveForLaunch('one'));
    await pool.settled();
    expect(botFather.bots.get(bot.username)?.name).toBe('one');
    expect(countTelegramBots(db)).toBe(2);
  });

  it('talks to BotFather one conversation at a time', async () => {
    const { pool, db, botFather, opened } = poolWith();
    storedBot(db, botFather, 'trk_00000001_bot');
    storedBot(db, botFather, 'trk_00000002_bot');
    await Promise.all([
      pool.reserveForLaunch('one'),
      pool.reserveForLaunch('two'),
      pool.reserveForLaunch('three'),
    ]);
    await pool.settled();
    expect(opened.mostOpen).toBe(1);
  });
});
