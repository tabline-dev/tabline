import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import {
  addTelegramBot,
  BotFatherBusy,
  BotFatherRefused,
  BotFatherSilent,
  BotLimitReached,
  bindTelegramBot,
  cancelTelegramBotReservation,
  countTelegramBots,
  freeTelegramBots,
  reserveTelegramBot,
  type TelegramBot,
  TelegramSignedOut,
  telegramBotFolder,
  telegramBotOfSession,
} from '@tracker/core';
import type { StoredTelegramAccount } from './account-file.ts';
import type { BotFather } from './bot-father.ts';
import { writeBotFolder } from './bot-folder.ts';

export type BotFatherWork = <T>(work: (botFather: BotFather) => Promise<T>) => Promise<T>;

export interface BotPoolWaits {
  readonly createMs: number;
  readonly renameMs: number;
  readonly limitBackoffMs: number;
}

export const defaultBotPoolWaits: BotPoolWaits = {
  createMs: 60_000,
  renameMs: 15_000,
  limitBackoffMs: 600_000,
};

export const botFatherBotLimit = 20;
const botNameLength = 64;
const usernameRetries = 3;
const spareBotName = 'Claude Code session';
const closeWaitMs = 3000;

export interface BotProfileHooks {
  readonly nameFor: (displayName: string) => string;
  readonly isNamed: (bot: TelegramBot, name: string) => boolean;
  readonly onCreated: (bot: TelegramBot, name: string) => void;
  readonly onNamed: (bot: TelegramBot, name: string) => void;
  readonly onGiven: (bot: TelegramBot) => void;
}

const plainNames: BotProfileHooks = {
  nameFor: (displayName) => botNameOf(displayName),
  isNamed: () => false,
  onCreated: () => undefined,
  onNamed: () => undefined,
  onGiven: () => undefined,
};

export interface BotPoolOptions {
  readonly db: DatabaseSync;
  readonly home: string;
  readonly account: () => StoredTelegramAccount | null;
  readonly storedUserId: () => string | null;
  readonly withBotFather: BotFatherWork;
  readonly logFailure: (error: unknown) => void;
  readonly waits?: BotPoolWaits;
  readonly now?: () => number;
  readonly newUsername?: () => string;
  readonly profile?: BotProfileHooks;
}

export type BotGiving =
  | { readonly kind: 'given'; readonly bot: TelegramBot; readonly stateDir: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'failed'; readonly notice: string };

export interface BotPool {
  readonly reserveForLaunch: (launchName: string, displayName: string) => Promise<BotGiving>;
  readonly giveToSession: (sessionId: string, displayName: string) => Promise<BotGiving>;
  readonly cancelReservation: (bot: TelegramBot) => void;
  readonly isReady: () => boolean;
  readonly runBotFather: BotFatherWork;
  readonly busyUntil: () => number | null;
  readonly stateDirOfSession: (sessionId: string) => string | null;
  readonly keepSpare: () => void;
  readonly settled: () => Promise<void>;
  readonly close: () => Promise<void>;
}

interface CreationBlock {
  readonly until: number;
  readonly error: unknown;
  readonly botCount: number | null;
}

interface Creation {
  readonly name: string;
  readonly bot: Promise<TelegramBot>;
}

type Waited<T> =
  | { readonly kind: 'done'; readonly value: T }
  | { readonly kind: 'failed'; readonly error: unknown }
  | { readonly kind: 'timeout' };

export function randomBotUsername(): string {
  return `trk_${randomBytes(4).toString('hex')}_bot`;
}

export function botNameOf(displayName: string): string {
  const name = Array.from(displayName.trim()).slice(0, botNameLength).join('');
  return name === '' ? spareBotName : name;
}

export function createBotPool(options: BotPoolOptions): BotPool {
  const { db, home } = options;
  const waits = options.waits ?? defaultBotPoolWaits;
  const now = options.now ?? Date.now;
  const newUsername = options.newUsername ?? randomBotUsername;
  const profile = options.profile ?? plainNames;
  let queue: Promise<unknown> = Promise.resolve();
  let creation: Creation | null = null;
  let block: CreationBlock | null = null;
  let spareCheck: Promise<void> = Promise.resolve();
  let closed = false;

  const withBotFather = <T>(work: (botFather: BotFather) => Promise<T>): Promise<T> => {
    const turn = queue
      .catch(() => undefined)
      .then(() => (closed ? Promise.reject(new TelegramSignedOut()) : options.withBotFather(work)));
    queue = turn;
    return turn;
  };

  const firstFree = () => freeTelegramBots(db)[0] ?? null;

  const blockingError = (): unknown => {
    if (block === null) return null;
    const stillCounting = block.botCount === null || countTelegramBots(db) === block.botCount;
    if (now() >= block.until || !stillCounting) {
      block = null;
      return null;
    }
    if (block.error instanceof BotFatherBusy) {
      return new BotFatherBusy(Math.ceil((block.until - now()) / 1000));
    }
    return block.error;
  };

  const noteCreationFailure = (error: unknown) => {
    if (error instanceof BotFatherBusy) {
      block = { until: now() + error.retryAfterSeconds * 1000, error, botCount: null };
    } else if (error instanceof BotLimitReached) {
      block = { until: now() + waits.limitBackoffMs, error, botCount: countTelegramBots(db) };
    }
    options.logFailure(error);
  };

  const createBot = (name: string) =>
    withBotFather(async (botFather) => {
      for (let retry = 0; ; retry += 1) {
        const username = newUsername();
        try {
          const created = await botFather.createBot(name, username);
          const bot = addTelegramBot(db, {
            telegramBotId: created.botId,
            username,
            token: created.token,
          });
          profile.onCreated(bot, name);
          return bot;
        } catch (error) {
          if (retry < usernameRetries && isUsernameTaken(error)) continue;
          throw error;
        }
      }
    });

  const startCreation = (name: string): Creation => {
    if (creation !== null) return creation;
    const started: Creation = {
      name,
      bot: createBot(name).finally(() => {
        if (creation === started) creation = null;
      }),
    };
    creation = started;
    started.bot.catch(noteCreationFailure);
    return started;
  };

  const spareIsMissing = () =>
    creation === null && firstFree() === null && blockingError() === null;

  const keepSpare = () => {
    if (closed) return;
    spareCheck = spareCheck.then(async () => {
      if (!spareIsMissing() || options.account() === null) return;
      await startCreation(spareBotName).bot.catch(() => undefined);
    });
  };

  const runBotFather = <T>(work: (botFather: BotFather) => Promise<T>): Promise<T> =>
    withBotFather(work).catch((error: unknown) => {
      if (error instanceof BotFatherBusy) {
        block = { until: now() + error.retryAfterSeconds * 1000, error, botCount: null };
      }
      throw error;
    });

  const busyUntil = () => {
    const blocked = blockingError();
    return blocked instanceof BotFatherBusy && block !== null ? block.until : null;
  };

  const rename = async (bot: TelegramBot, name: string) => {
    const renaming = runBotFather((botFather) => botFather.setName(bot.username, name)).then(() => {
      profile.onNamed(bot, name);
    });
    renaming.catch(options.logFailure);
    await waitWithin(renaming, waits.renameMs);
  };

  const give = async (claim: (bot: TelegramBot) => void, displayName: string) => {
    const account = options.account();
    if (account === null) return { kind: 'none' } as const;
    const name = profile.nameFor(displayName);
    const deadline = now() + waits.createMs;
    let bot = firstFree();
    let named = false;
    while (bot === null) {
      const blocked = blockingError();
      if (blocked !== null) return failedBecause(reasonOf(blocked));
      const pending = startCreation(name);
      const waited = await waitWithin(pending.bot, deadline - now());
      if (waited.kind === 'timeout') {
        return failedBecause(`BotFather did not create one within ${secondsOf(waits.createMs)}`);
      }
      if (waited.kind === 'failed') {
        const signedOut = options.account() === null;
        return failedBecause(reasonOf(signedOut ? new TelegramSignedOut() : waited.error));
      }
      bot = firstFree();
      named = bot?.id === waited.value.id && pending.name === name;
    }
    claim(bot);
    const stateDir = writeBotFolder(home, bot, account.userId);
    if (!named && !profile.isNamed(bot, name)) await rename(bot, name);
    profile.onGiven(bot);
    keepSpare();
    return { kind: 'given', bot, stateDir } as const;
  };

  return {
    reserveForLaunch: (launchName, displayName) =>
      give((bot) => {
        reserveTelegramBot(db, bot.id, launchName);
      }, displayName),
    giveToSession: (sessionId, displayName) =>
      give((bot) => {
        bindTelegramBot(db, bot.telegramBotId, sessionId);
      }, displayName),
    cancelReservation: (bot) => {
      cancelTelegramBotReservation(db, bot.id);
    },
    isReady: () => options.account() !== null,
    runBotFather,
    busyUntil,
    stateDirOfSession: (sessionId) => {
      const bot = telegramBotOfSession(db, sessionId);
      if (bot === null) return null;
      const userId = options.storedUserId();
      if (userId !== null) return writeBotFolder(home, bot, userId);
      const folder = telegramBotFolder(home, bot.telegramBotId);
      return existsSync(folder) ? folder : null;
    },
    keepSpare,
    settled: async () => {
      await spareCheck;
      await queue.catch(() => undefined);
    },
    close: async () => {
      closed = true;
      await waitWithin(
        spareCheck.then(() => queue.catch(() => undefined)),
        closeWaitMs,
      );
    },
  };
}

function isUsernameTaken(error: unknown): boolean {
  return error instanceof BotFatherRefused && /taken|occupied/i.test(error.reply);
}

function failedBecause(reason: string): BotGiving {
  return { kind: 'failed', notice: `Started without a Telegram bot: ${reason}` };
}

function secondsOf(waitMs: number): string {
  const seconds = Math.round(waitMs / 1000);
  return `${String(seconds)} ${seconds === 1 ? 'second' : 'seconds'}`;
}

function reasonOf(error: unknown): string {
  if (error instanceof BotLimitReached) {
    return `the account already has ${String(botFatherBotLimit)} bots`;
  }
  if (error instanceof BotFatherBusy) {
    return `BotFather asks to wait ${secondsOf(error.retryAfterSeconds * 1000)}`;
  }
  if (error instanceof BotFatherSilent) return 'BotFather did not answer';
  if (error instanceof BotFatherRefused) return 'BotFather refused to create one';
  if (error instanceof TelegramSignedOut) return 'the Telegram account is signed out';
  return 'Telegram could not be reached';
}

async function waitWithin<T>(work: Promise<T>, waitMs: number): Promise<Waited<T>> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<Waited<T>>((resolve) => {
    timer = setTimeout(
      () => {
        resolve({ kind: 'timeout' });
      },
      Math.max(waitMs, 0),
    );
  });
  try {
    return await Promise.race([
      work.then(
        (value): Waited<T> => ({ kind: 'done', value }),
        (error: unknown): Waited<T> => ({ kind: 'failed', error }),
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
