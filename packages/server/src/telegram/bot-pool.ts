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
  freeTelegramBots,
  type TelegramBot,
  TelegramSignedOut,
  telegramBotFolder,
  telegramBotOfSession,
} from '@tracker/core';
import type { StoredTelegramAccount } from './account-file.ts';
import type { BotFather } from './bot-father.ts';
import { writeBotFolder } from './bot-folder.ts';

export interface OpenBotFather {
  readonly botFather: BotFather;
  readonly close: () => Promise<void>;
}

export type BotFatherOpener = (account: StoredTelegramAccount) => Promise<OpenBotFather>;

export interface BotPoolWaits {
  readonly createMs: number;
  readonly renameMs: number;
  readonly reservationMs: number;
}

export const defaultBotPoolWaits: BotPoolWaits = {
  createMs: 60_000,
  renameMs: 15_000,
  reservationMs: 600_000,
};

export const botFatherBotLimit = 20;
const botNameLength = 64;
const usernameRetries = 3;
const spareBotName = 'Claude Code session';
const closeWaitMs = 3000;

export interface BotPoolOptions {
  readonly db: DatabaseSync;
  readonly home: string;
  readonly account: () => Promise<StoredTelegramAccount | null>;
  readonly storedUserId: () => string | null;
  readonly openBotFather: BotFatherOpener;
  readonly logFailure: (error: unknown) => void;
  readonly waits?: BotPoolWaits;
  readonly now?: () => number;
  readonly newUsername?: () => string;
}

export type BotGiving =
  | { readonly kind: 'given'; readonly bot: TelegramBot; readonly stateDir: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'failed'; readonly notice: string };

export interface BotPool {
  readonly reserveForLaunch: (displayName: string) => Promise<BotGiving>;
  readonly giveToSession: (sessionId: string, displayName: string) => Promise<BotGiving>;
  readonly cancelReservation: (bot: TelegramBot) => void;
  readonly stateDirOfSession: (sessionId: string) => string | null;
  readonly keepSpare: () => void;
  readonly settled: () => Promise<void>;
  readonly close: () => Promise<void>;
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
  const reservedUntil = new Map<number, number>();
  let queue: Promise<unknown> = Promise.resolve();
  let creation: Creation | null = null;
  let spareCheck: Promise<void> = Promise.resolve();
  let closed = false;

  const withBotFather = <T>(work: (botFather: BotFather) => Promise<T>): Promise<T> => {
    const turn = queue
      .catch(() => undefined)
      .then(async () => {
        const account = closed ? null : await options.account();
        if (account === null) throw new TelegramSignedOut();
        const opened = await options.openBotFather(account);
        try {
          return await work(opened.botFather);
        } finally {
          await opened.close();
        }
      });
    queue = turn;
    return turn;
  };

  const isReserved = (bot: TelegramBot) => {
    const until = reservedUntil.get(bot.id);
    if (until === undefined) return false;
    if (until > now()) return true;
    reservedUntil.delete(bot.id);
    return false;
  };

  const firstFree = () => freeTelegramBots(db).find((bot) => !isReserved(bot)) ?? null;

  const createBot = (name: string) =>
    withBotFather(async (botFather) => {
      for (let retry = 0; ; retry += 1) {
        const username = newUsername();
        try {
          const created = await botFather.createBot(name, username);
          if (closed) throw new TelegramSignedOut();
          return addTelegramBot(db, {
            telegramBotId: created.botId,
            username,
            token: created.token,
          });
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
    started.bot.catch(() => undefined);
    return started;
  };

  const spareIsMissing = () => creation === null && firstFree() === null;

  const ensureSpare = async () => {
    if (!spareIsMissing() || (await options.account()) === null) return;
    if (spareIsMissing()) await startCreation(spareBotName).bot;
  };

  const keepSpare = () => {
    if (closed) return;
    spareCheck = spareCheck.then(() => ensureSpare().catch(options.logFailure));
  };

  const rename = async (bot: TelegramBot, name: string) => {
    const renaming = withBotFather((botFather) => botFather.setName(bot.username, name));
    renaming.catch(options.logFailure);
    await waitWithin(renaming, waits.renameMs);
  };

  const give = async (claim: (bot: TelegramBot) => void, displayName: string) => {
    const account = await options.account();
    if (account === null) return { kind: 'none' } as const;
    const name = botNameOf(displayName);
    const deadline = now() + waits.createMs;
    let bot = firstFree();
    let named = false;
    while (bot === null) {
      const pending = startCreation(name);
      const waited = await waitWithin(pending.bot, deadline - now());
      if (waited.kind === 'timeout') {
        return failedBecause(`BotFather did not create one within ${secondsOf(waits.createMs)}`);
      }
      if (waited.kind === 'failed') {
        const signedOut = (await options.account()) === null;
        return failedBecause(reasonOf(signedOut ? new TelegramSignedOut() : waited.error));
      }
      bot = firstFree();
      named = bot?.id === waited.value.id && pending.name === name;
    }
    claim(bot);
    const stateDir = writeBotFolder(home, bot, account.userId);
    if (!named) await rename(bot, name);
    keepSpare();
    return { kind: 'given', bot, stateDir } as const;
  };

  return {
    reserveForLaunch: (displayName) =>
      give((bot) => {
        reservedUntil.set(bot.id, now() + waits.reservationMs);
      }, displayName),
    giveToSession: (sessionId, displayName) =>
      give((bot) => {
        bindTelegramBot(db, bot.telegramBotId, sessionId);
      }, displayName),
    cancelReservation: (bot) => {
      reservedUntil.delete(bot.id);
    },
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
