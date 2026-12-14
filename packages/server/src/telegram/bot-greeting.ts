import type { DatabaseSync } from 'node:sqlite';
import {
  markTelegramBotGreeted,
  type TelegramBot,
  telegramBotChatOpened,
  telegramBotGreeted,
} from '@tracker/core';
import { type BotApi, withoutToken } from './bot-api.ts';
import { allowedChatsOf } from './bot-folder.ts';

export interface SessionGreeting {
  readonly sessionName: string;
  readonly folder: string;
  readonly card: { readonly id: number; readonly title: string } | null;
}

export interface BotGreeter {
  readonly greet: (bot: TelegramBot, greeting: SessionGreeting) => void;
  readonly greetOnceChatOpens: (
    bot: TelegramBot,
    greeting: SessionGreeting,
    chatOpened: Promise<void>,
  ) => void;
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

const chatNotFoundPattern = /chat not found/i;

function pressStartHint(bot: TelegramBot): string {
  return `. Open @${bot.username} in Telegram and press Start.`;
}

export function createBotGreeter(options: BotGreeterOptions): BotGreeter {
  const { db, home } = options;
  const greeting = new Set<number>();
  const unopenedChats = new Set<number>();

  const sendGreeting = async (bot: TelegramBot, text: string) => {
    const api = options.botApi();
    let delivered = false;
    for (const chatId of allowedChatsOf(home, bot.telegramBotId)) {
      try {
        await api.sendMessage(bot.token, chatId, text);
        delivered = true;
      } catch (error) {
        const reason = withoutToken(
          error instanceof Error ? error.message : String(error),
          bot.token,
        );
        const chatNotFound = chatNotFoundPattern.test(reason);
        if (chatNotFound) unopenedChats.add(bot.id);
        options.logFailure(
          new Error(
            `@${bot.username} could not say it is ready in Telegram: ${reason}${chatNotFound ? pressStartHint(bot) : ''}`,
          ),
        );
      }
    }
    if (!delivered) return;
    unopenedChats.delete(bot.id);
    markTelegramBotGreeted(db, bot.id);
  };

  const greet = (bot: TelegramBot, session: SessionGreeting) => {
    if (greeting.has(bot.id) || telegramBotGreeted(db, bot.id)) return;
    if (unopenedChats.has(bot.id) && !telegramBotChatOpened(db, bot.id)) return;
    greeting.add(bot.id);
    void sendGreeting(bot, greetingText(session, options.userHome))
      .catch(options.logFailure)
      .finally(() => {
        greeting.delete(bot.id);
      });
  };

  return {
    greet,
    greetOnceChatOpens: (bot, session, chatOpened) => {
      void chatOpened
        .then(() => {
          greet(bot, session);
        })
        .catch(options.logFailure);
    },
  };
}
