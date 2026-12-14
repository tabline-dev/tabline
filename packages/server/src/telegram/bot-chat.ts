import type { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { markTelegramBotChatOpened, type TelegramBot, telegramBotChatOpened } from '@tracker/core';
import { type BotApi, BotApiRefused, type BotUpdate, withoutToken } from './bot-api.ts';

export const boardStartParam = 'board';
const unconfirmedPollPauseMs = 1000;

export interface BotChatWaits {
  readonly startMs: number;
  readonly updatesMs: number;
}

export const defaultBotChatWaits: BotChatWaits = {
  startMs: 15_000,
  updatesMs: 10_000,
};

export interface BotChatOptions {
  readonly db: DatabaseSync;
  readonly isSignedIn: () => boolean;
  readonly startBot: (username: string, startParam: string) => Promise<void>;
  readonly botApi: () => BotApi;
  readonly logFailure: (error: unknown) => void;
  readonly waits?: BotChatWaits;
}

export type BotChatOpener = (bot: TelegramBot) => Promise<void>;

export function createBotChatOpener(options: BotChatOptions): BotChatOpener {
  const { db } = options;
  const waits = options.waits ?? defaultBotChatWaits;
  const opening = new Map<number, Promise<void>>();

  const logFailureOf = (bot: TelegramBot, what: string, error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);
    options.logFailure(new Error(`@${bot.username} ${what}: ${withoutToken(reason, bot.token)}`));
  };

  const awaitStart = async (api: BotApi, token: string): Promise<boolean> => {
    const deadline = Date.now() + waits.updatesMs;
    for (;;) {
      const remainingMs = deadline - Date.now();
      const waitSeconds = remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
      const updates = await api.getUpdates(token, null, waitSeconds);
      const startIndex = updates.findIndex(isStartCommand);
      const start = updates[startIndex];
      if (start !== undefined) {
        if (updates.slice(0, startIndex).every(isStartCommand)) {
          await api.getUpdates(token, start.updateId + 1, 0);
        }
        return true;
      }
      const leftMs = deadline - Date.now();
      if (leftMs <= 0) return false;
      if (updates.length > 0) await sleep(Math.min(unconfirmedPollPauseMs, leftMs));
    }
  };

  const open = async (bot: TelegramBot) => {
    try {
      await withinDeadline(options.startBot(bot.username, boardStartParam), waits.startMs);
    } catch (error) {
      logFailureOf(bot, 'could not open its chat in Telegram', error);
      return;
    }
    markTelegramBotChatOpened(db, bot.id);
    try {
      const api = options.botApi();
      if (await awaitStart(api, bot.token)) return;
      logFailureOf(
        bot,
        'could not confirm its /start in Telegram',
        `no /start arrived within ${String(waits.updatesMs)} ms`,
      );
    } catch (error) {
      if (isAnotherUpdatesReader(error)) return;
      logFailureOf(bot, 'could not confirm its /start in Telegram', error);
    }
  };

  return (bot) => {
    const running = opening.get(bot.id);
    if (running !== undefined) return running;
    if (!options.isSignedIn() || telegramBotChatOpened(db, bot.id)) return Promise.resolve();
    const started = open(bot).finally(() => {
      opening.delete(bot.id);
    });
    opening.set(bot.id, started);
    return started;
  };
}

function isAnotherUpdatesReader(error: unknown): boolean {
  return error instanceof BotApiRefused && error.message.startsWith('Conflict:');
}

function isStartCommand(update: BotUpdate): boolean {
  return update.text === '/start' || update.text?.startsWith('/start ') === true;
}

async function withinDeadline(work: Promise<void>, deadlineMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Telegram did not answer within ${String(deadlineMs)} ms`));
    }, deadlineMs);
  });
  try {
    await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
