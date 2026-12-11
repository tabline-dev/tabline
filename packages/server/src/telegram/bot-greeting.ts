import type { DatabaseSync } from 'node:sqlite';
import { markTelegramBotGreeted, type TelegramBot, telegramBotGreeted } from '@tracker/core';
import type { BotApi } from './bot-api.ts';
import { allowedChatsOf } from './bot-folder.ts';

export interface SessionGreeting {
  readonly sessionName: string;
  readonly folder: string;
  readonly card: { readonly id: number; readonly title: string } | null;
}

export interface BotGreeter {
  readonly greet: (bot: TelegramBot, greeting: SessionGreeting) => void;
}

export interface BotGreeterOptions {
  readonly db: DatabaseSync;
  readonly home: string;
  readonly userHome: string;
  readonly botApi: () => BotApi;
  readonly logFailure: (error: unknown) => void;
}

export function greetingText(greeting: SessionGreeting, userHome: string): string {
  const { card } = greeting;
  const cardLine =
    card === null
      ? []
      : [
          card.title.trim() === greeting.sessionName
            ? `Card #${String(card.id)}`
            : `Card #${String(card.id)}: ${card.title}`,
        ];
  return [
    `Ready. Connected to session “${greeting.sessionName}”.`,
    `Folder: ${shownFolder(greeting.folder, userHome)}`,
    ...cardLine,
    'Write here to talk to the session. /files lists the files it wrote.',
  ].join('\n');
}

function shownFolder(folder: string, userHome: string): string {
  if (folder === userHome) return '~';
  return folder.startsWith(`${userHome}/`) ? `~${folder.slice(userHome.length)}` : folder;
}

function withoutToken(text: string, token: string): string {
  return text.replaceAll(token, '<token>').replaceAll(encodeURIComponent(token), '<token>');
}

export function createBotGreeter(options: BotGreeterOptions): BotGreeter {
  const { db, home } = options;
  const greeting = new Set<number>();

  const sendGreeting = async (bot: TelegramBot, text: string) => {
    const api = options.botApi();
    let delivered = false;
    for (const chatId of allowedChatsOf(home, bot.telegramBotId)) {
      try {
        await api.sendMessage(bot.token, chatId, text);
        delivered = true;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        options.logFailure(
          new Error(
            `@${bot.username} could not say it is ready in Telegram: ${withoutToken(reason, bot.token)}`,
          ),
        );
      }
    }
    if (delivered) markTelegramBotGreeted(db, bot.id);
  };

  return {
    greet: (bot, session) => {
      if (greeting.has(bot.id) || telegramBotGreeted(db, bot.id)) return;
      greeting.add(bot.id);
      void sendGreeting(bot, greetingText(session, options.userHome))
        .catch(options.logFailure)
        .finally(() => {
          greeting.delete(bot.id);
        });
    },
  };
}
