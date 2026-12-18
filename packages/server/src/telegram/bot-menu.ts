import type { DatabaseSync } from 'node:sqlite';
import { type BotMenuCommand, listTelegramBots, telegramBotProfile } from '@tracker/core';
import { type BotApi, withoutToken } from './bot-api.ts';

export const telegramPluginCommands: readonly BotMenuCommand[] = [
  { command: 'start', description: 'Welcome and setup guide' },
  { command: 'help', description: 'What this bot can do' },
  { command: 'status', description: 'Check your pairing status' },
];

export const defaultMenuCheckMs = 60_000;

export interface BotMenuKeeperOptions {
  readonly db: DatabaseSync;
  readonly botApi: () => BotApi;
  readonly logFailure: (error: unknown) => void;
  readonly checkMs?: number;
}

export interface BotMenuKeeper {
  readonly check: () => Promise<void>;
  readonly close: () => void;
}

export function privateChatMenuOf(
  profileCommands: readonly BotMenuCommand[],
): readonly BotMenuCommand[] {
  const own = new Set(profileCommands.map((entry) => entry.command));
  return [...profileCommands, ...telegramPluginCommands.filter((entry) => !own.has(entry.command))];
}

function sameMenu(left: readonly BotMenuCommand[], right: readonly BotMenuCommand[]): boolean {
  return (
    left.length === right.length &&
    left.every(
      (entry, index) =>
        entry.command === right[index]?.command && entry.description === right[index].description,
    )
  );
}

export function createBotMenuKeeper(options: BotMenuKeeperOptions): BotMenuKeeper {
  const { db } = options;
  const failing = new Set<number>();
  let running: Promise<void> | null = null;

  const checkAll = async () => {
    const wanted = privateChatMenuOf(telegramBotProfile(db).commands);
    const api = options.botApi();
    for (const bot of listTelegramBots(db)) {
      if (bot.sessionId === null) continue;
      try {
        const shown = await api.getPrivateChatCommands(bot.token);
        if (!sameMenu(shown, wanted)) await api.setPrivateChatCommands(bot.token, wanted);
        failing.delete(bot.id);
      } catch (error) {
        if (failing.has(bot.id)) continue;
        failing.add(bot.id);
        const reason = error instanceof Error ? error.message : String(error);
        options.logFailure(new Error(`@${bot.username} menu: ${withoutToken(reason, bot.token)}`));
      }
    }
  };

  const check = () => {
    running ??= checkAll().finally(() => {
      running = null;
    });
    return running;
  };

  const timer = setInterval(() => {
    void check();
  }, options.checkMs ?? defaultMenuCheckMs);
  timer.unref();

  return {
    check,
    close: () => {
      clearInterval(timer);
    },
  };
}
