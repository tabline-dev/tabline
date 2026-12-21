import type { DatabaseSync } from 'node:sqlite';
import {
  addTelegramBot,
  appliedProfileHashes,
  BotFatherRefused,
  bindTelegramBot,
  databasePath,
  ensureProject,
  openDatabase,
  recordSession,
  saveTelegramBotProfile,
  type TelegramBot,
  type TelegramBotProfile,
  telegramBotProfile,
  telegramBotWithId,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { StoredTelegramAccount } from '../../src/telegram/account-file.ts';
import type { BotFather } from '../../src/telegram/bot-father.ts';
import { type BotPool, createBotPool } from '../../src/telegram/bot-pool.ts';
import { hashesOfNewBot, hashOf, writeAvatar } from '../../src/telegram/bot-profile.ts';
import {
  createProfileUpdater,
  type ProfileUpdater,
  profileHooksOf,
} from '../../src/telegram/profile-updater.ts';
import { tempFolder } from '../temp-folder.ts';
import { type FakeBotFather, fakeBotFather } from './fake-bot-father.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

const account: StoredTelegramAccount = {
  apiId: 12345,
  apiHash: 'hash',
  session: 's',
  userId: '777000123',
  username: 'ada',
  phone: null,
};

interface Board {
  readonly db: DatabaseSync;
  readonly home: string;
  readonly botFather: FakeBotFather;
  readonly pool: BotPool;
  readonly updater: ProfileUpdater;
  readonly settled: () => Promise<void>;
}

interface Clock {
  now: number;
  sessionName: string;
}

function boardWith(
  botFatherOf: (fake: FakeBotFather) => BotFather = (fake) => fake,
  home = tempFolder('tabline-profile-'),
  sharedBotFather: FakeBotFather = fakeBotFather(),
  clock: Clock | null = null,
): Board {
  const db = openDatabase(databasePath(home));
  onTestFinished(() => {
    if (db.isOpen) db.close();
  });
  const botFather = sharedBotFather;
  let updater: ProfileUpdater | null = null;
  const pool = createBotPool({
    db,
    home,
    account: () => account,
    storedUserId: () => account.userId,
    withBotFather: (work) => work(botFatherOf(botFather)),
    logFailure: () => undefined,
    profile: profileHooksOf(db, () => {
      if (updater === null) throw new Error('no updater yet');
      return updater;
    }),
  });
  const created = createProfileUpdater({
    db,
    home,
    run: pool.runBotFather,
    busyUntil: pool.busyUntil,
    isReady: pool.isReady,
    sessionNameOf: () => clock?.sessionName ?? 'tracker',
    logFailure: () => undefined,
    ...(clock === null ? {} : { now: () => clock.now }),
  });
  updater = created;
  onTestFinished(async () => {
    created.close();
    await pool.close();
  });
  return {
    db,
    home,
    botFather,
    pool,
    updater: created,
    settled: async () => {
      await pool.settled();
      await created.settled();
      await pool.settled();
    },
  };
}

function withProfile(db: DatabaseSync, changes: Partial<TelegramBotProfile>): void {
  saveTelegramBotProfile(db, { ...telegramBotProfile(db), ...changes });
}

function oldBot(board: Board, username: string, profileName = 'Old'): TelegramBot {
  const botId = String(6_000_000_000 + board.botFather.bots.size);
  board.botFather.bots.set(username, {
    botId,
    token: `${botId}:${'B'.repeat(35)}`,
    name: profileName,
    description: '',
    about: '',
    userpic: null,
    commands: [],
  });
  const bot = addTelegramBot(board.db, { telegramBotId: botId, username, token: 't' });
  profileHooksOf(board.db, () => board.updater).onCreated(bot, profileName);
  return bot;
}

function onSession(board: Board, bot: TelegramBot): void {
  recordSession(board.db, {
    id: sessionId,
    projectId: ensureProject(board.db, '/work/app').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
  });
  bindTelegramBot(board.db, bot.telegramBotId, sessionId);
}

const calls = (board: Board) => board.botFather.calls.map((call) => call.split(' ')[0]);

describe('applying the profile when a bot is given out', () => {
  it('names a new bot from the template and sets only the parts the profile changes', async () => {
    const board = boardWith();
    withProfile(board.db, { nameTemplate: 'Claude: {session}', description: 'Works on code.' });
    const giving = await board.pool.reserveForLaunch('tabline-00000001', 'tracker');
    if (giving.kind !== 'given') throw new Error('no bot');
    await board.settled();
    const profile = board.botFather.bots.get(giving.bot.username);
    expect(profile?.name).toBe('Claude: tracker');
    expect(profile?.description).toBe('Works on code.');
    expect(calls(board).filter((call) => call !== 'createBot')).toEqual(['setDescription']);
  });

  it('renames a reused bot and sets what differs from its last profile', async () => {
    const board = boardWith();
    const bot = oldBot(board, 'tabline_00000001_bot');
    withProfile(board.db, {
      about: 'A Claude Code session',
      commands: [{ command: 'status', description: 'Say where you are' }],
    });
    const giving = await board.pool.reserveForLaunch('tabline-00000001', 'tracker');
    expect(giving).toMatchObject({ kind: 'given', bot: { id: bot.id } });
    await board.settled();
    const profile = board.botFather.bots.get('tabline_00000001_bot');
    expect(profile).toMatchObject({ name: 'tracker', about: 'A Claude Code session' });
    expect(profile?.commands).toEqual([{ command: 'status', description: 'Say where you are' }]);
    expect(appliedProfileHashes(board.db, bot.id).name).toBe(hashOf('tracker'));
  });

  it('does not rename a reused bot that already carries the name', async () => {
    const board = boardWith();
    oldBot(board, 'tabline_00000001_bot', 'tracker');
    await board.pool.reserveForLaunch('tabline-00000001', 'tracker');
    await board.settled();
    expect(calls(board)).not.toContain('setName');
  });
});

describe('applying a saved profile to every bot', () => {
  it('updates bound and free bots for the changed parts only', async () => {
    const board = boardWith();
    const bound = oldBot(board, 'tabline_00000001_bot', 'tracker');
    oldBot(board, 'tabline_00000002_bot');
    onSession(board, bound);
    withProfile(board.db, { about: 'New about' });
    board.updater.recheckAll();
    expect(board.updater.status()).toMatchObject({ state: 'updating', bots: 2 });
    await board.settled();
    expect(board.botFather.calls).toEqual([
      'setAbout tabline_00000001_bot',
      'setAbout tabline_00000002_bot',
    ]);
    expect(board.updater.status()).toEqual({
      state: 'up-to-date',
      bots: 0,
      waitSeconds: null,
      failures: [],
    });
  });

  it('names only bots that serve a session', async () => {
    const board = boardWith();
    const bound = oldBot(board, 'tabline_00000001_bot');
    oldBot(board, 'tabline_00000002_bot');
    onSession(board, bound);
    withProfile(board.db, { nameTemplate: 'Bot of {session}' });
    board.updater.recheckAll();
    await board.settled();
    expect(board.botFather.calls).toEqual(['setName tabline_00000001_bot']);
    expect(board.botFather.bots.get('tabline_00000001_bot')?.name).toBe('Bot of tracker');
  });

  it('records the name BotFather was given even when the title changes meanwhile', async () => {
    const clock: Clock = { now: 0, sessionName: 'First title' };
    const board = boardWith(
      (fake) => ({
        ...fake,
        setName: async (username, name) => {
          await fake.setName(username, name);
          clock.sessionName = 'Second title';
        },
      }),
      tempFolder('tabline-profile-'),
      fakeBotFather(),
      clock,
    );
    const bound = oldBot(board, 'tabline_00000001_bot');
    onSession(board, bound);
    const served = telegramBotWithId(board.db, bound.telegramBotId);
    if (served === null) throw new Error('no bot');
    board.updater.queueBot(served, ['name']);
    await board.settled();
    expect(board.botFather.bots.get('tabline_00000001_bot')?.name).toBe('First title');
    expect(board.db.prepare('SELECT name FROM telegram_bot WHERE id = ?').get(bound.id)).toEqual({
      name: 'First title',
    });
  });

  it('sets the avatar and sets it again only when the image changes', async () => {
    const board = boardWith();
    oldBot(board, 'tabline_00000001_bot');
    writeAvatar(
      board.home,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
      'png',
    );
    withProfile(board.db, { avatar: 'png' });
    board.updater.recheckAll();
    await board.settled();
    board.updater.recheckAll();
    await board.settled();
    expect(board.botFather.calls).toEqual(['setUserpic tabline_00000001_bot']);
    writeAvatar(
      board.home,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2]),
      'png',
    );
    board.updater.recheckAll();
    await board.settled();
    expect(board.botFather.calls).toHaveLength(2);
  });

  it('reports a failed bot with the reason and goes on with the others', async () => {
    const board = boardWith((fake) => ({
      ...fake,
      setAbout: (username, text) =>
        username === 'tabline_00000001_bot'
          ? Promise.reject(new BotFatherRefused('Invalid bot selected.'))
          : fake.setAbout(username, text),
    }));
    oldBot(board, 'tabline_00000001_bot');
    oldBot(board, 'tabline_00000002_bot');
    withProfile(board.db, { about: 'New about' });
    board.updater.recheckAll();
    await board.settled();
    expect(board.botFather.bots.get('tabline_00000002_bot')?.about).toBe('New about');
    expect(board.updater.status()).toMatchObject({
      state: 'up-to-date',
      failures: [
        { username: 'tabline_00000001_bot', reason: 'BotFather refused: Invalid bot selected.' },
      ],
    });
  });

  it('waits as long as BotFather asks and then goes on', async () => {
    const board = boardWith();
    oldBot(board, 'tabline_00000001_bot');
    oldBot(board, 'tabline_00000002_bot');
    withProfile(board.db, { about: 'New about' });
    board.botFather.busyForSeconds = 1;
    board.updater.recheckAll();
    await board.settled();
    expect(board.updater.status()).toMatchObject({ state: 'waiting', bots: 2, waitSeconds: 1 });
    board.botFather.busyForSeconds = null;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await board.settled();
    expect(board.updater.status().state).toBe('up-to-date');
    expect(board.botFather.bots.get('tabline_00000002_bot')?.about).toBe('New about');
  });

  it('finds what a restarted board still has to apply', async () => {
    const home = tempFolder('tabline-profile-');
    const shared = fakeBotFather();
    const before = boardWith((fake) => fake, home, shared);
    oldBot(before, 'tabline_00000001_bot');
    withProfile(before.db, { description: 'Saved before the restart' });
    before.updater.close();
    await before.pool.close();
    before.db.close();
    const after = boardWith((fake) => fake, home, shared);
    after.updater.recheckAll();
    await after.settled();
    expect(shared.bots.get('tabline_00000001_bot')?.description).toBe('Saved before the restart');
  });
});

describe('renaming a bot once its session has a title', () => {
  it('renames a bound bot after the title has stayed the same for two minutes', async () => {
    const clock: Clock = { now: 1_000_000, sessionName: 'tracker' };
    const board = boardWith((fake) => fake, tempFolder('tabline-profile-'), fakeBotFather(), clock);
    const bot = oldBot(board, 'tabline_00000001_bot', 'tracker');
    onSession(board, bot);
    board.updater.checkNames();
    clock.sessionName = 'Fix login';
    board.updater.checkNames();
    clock.now += 60_000;
    board.updater.checkNames();
    clock.sessionName = 'Fix the login form';
    board.updater.checkNames();
    clock.now += 119_000;
    board.updater.checkNames();
    await board.settled();
    expect(board.botFather.calls).toEqual([]);
    clock.now += 1000;
    board.updater.checkNames();
    await board.settled();
    expect(board.botFather.bots.get('tabline_00000001_bot')?.name).toBe('Fix the login form');
    clock.now += 600_000;
    board.updater.checkNames();
    await board.settled();
    expect(board.botFather.calls).toEqual(['setName tabline_00000001_bot']);
  });

  it('leaves free bots and a bot whose name is right alone', async () => {
    const clock: Clock = { now: 1_000_000, sessionName: 'tracker' };
    const board = boardWith((fake) => fake, tempFolder('tabline-profile-'), fakeBotFather(), clock);
    const bot = oldBot(board, 'tabline_00000001_bot', 'tracker');
    oldBot(board, 'tabline_00000002_bot');
    onSession(board, bot);
    board.updater.checkNames();
    clock.now += 600_000;
    board.updater.checkNames();
    await board.settled();
    expect(board.botFather.calls).toEqual([]);
  });
});

describe('the profile of a new bot', () => {
  it('counts as the empty profile BotFather gives every new bot', () => {
    expect(hashesOfNewBot('tracker')).toEqual({
      name: hashOf('tracker'),
      description: hashOf(''),
      about: hashOf(''),
      commands: hashOf('[]'),
    });
  });
});
