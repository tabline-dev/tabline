import type { DatabaseSync } from 'node:sqlite';
import { markTelegramBotChatOpened, type TelegramBot, telegramBotChatOpened } from '@tracker/core';
import { type BotApi, type BotUpdate, withoutToken } from './bot-api.ts';

export const boardStartParam = 'board';
const latestUpdateOnly = -1;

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

  const confirmStart = async (api: BotApi, token: string): Promise<boolean> => {
    const deadline = Date.now() + waits.updatesMs;
    let offset: number | null = null;
    for (;;) {
      const waitSeconds = Math.max(Math.floor((deadline - Date.now()) / 1000), 0);
      const updates = await api.getUpdates(token, offset, waitSeconds);
      const last = updates.at(-1);
      if (last !== undefined) offset = last.updateId + 1;
      if (updates.some(isStartCommand)) {
        await api.getUpdates(token, offset, 0);
        return true;
      }
      if (Date.now() >= deadline) return false;
    }
  };

  const forgetWaitingUpdates = async (api: BotApi, token: string): Promise<boolean> => {
    const [last] = await api.getUpdates(token, latestUpdateOnly, 0);
    if (last === undefined) return false;
    await api.getUpdates(token, last.updateId + 1, 0);
    return isStartCommand(last);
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
      if (await confirmStart(api, bot.token)) return;
      if (await forgetWaitingUpdates(api, bot.token)) return;
      logFailureOf(
        bot,
        'could not confirm its /start in Telegram',
        `no /start arrived within ${String(waits.updatesMs)} ms`,
      );
    } catch (error) {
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
