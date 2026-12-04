import { BotFatherSilent } from '@tracker/core';
import type { TelegramClient } from 'teleproto';
import { type BotFather, type BotFatherChat, conversationalBotFather } from './bot-father.ts';
import type { TelegramCredentials } from './telegram-connection.ts';
import {
  destroyQuietly,
  openTeleprotoClient,
  translatingFailures,
} from './teleproto-connection.ts';

const botFatherPeer = 'BotFather';
const defaultPollIntervalMs = 700;

export interface ChatMessage {
  readonly id: number;
  readonly out: boolean;
  readonly text: string;
}

export interface BotFatherMessages {
  readonly sendText: (text: string) => Promise<number>;
  readonly sendPhoto: (imagePath: string) => Promise<number>;
  readonly messagesAfter: (messageId: number) => Promise<readonly ChatMessage[]>;
}

export interface OpenBotFather {
  readonly botFather: BotFather;
  readonly close: () => Promise<void>;
}

export async function openTeleprotoBotFather(
  credentials: TelegramCredentials,
  session: string,
): Promise<OpenBotFather> {
  const { client } = await openTeleprotoClient(credentials, session);
  return {
    botFather: conversationalBotFather(polledBotFatherChat(botFatherMessagesOf(client))),
    close: () => destroyQuietly(client),
  };
}

export function botFatherMessagesOf(client: TelegramClient): BotFatherMessages {
  return {
    sendText: (text) =>
      translatingFailures(
        async () => (await client.sendMessage(botFatherPeer, { message: text })).id,
      ),
    sendPhoto: (imagePath) =>
      translatingFailures(
        async () => (await client.sendFile(botFatherPeer, { file: imagePath })).id,
      ),
    messagesAfter: (messageId) =>
      translatingFailures(async () =>
        (await client.getMessages(botFatherPeer, { minId: messageId, limit: 10 })).map(
          (message) => ({ id: message.id, out: message.out === true, text: message.message }),
        ),
      ),
  };
}

export function polledBotFatherChat(
  messages: BotFatherMessages,
  pollIntervalMs = defaultPollIntervalMs,
): BotFatherChat {
  let readUpToId = 0;
  return {
    send: async (text) => {
      readUpToId = await messages.sendText(text);
    },
    sendPhoto: async (imagePath) => {
      readUpToId = await messages.sendPhoto(imagePath);
    },
    nextReply: async (waitMs) => {
      const deadline = Date.now() + waitMs;
      for (;;) {
        const reply = (await messages.messagesAfter(readUpToId))
          .filter((message) => !message.out && message.id > readUpToId)
          .sort((first, second) => first.id - second.id)[0];
        if (reply !== undefined) {
          readUpToId = reply.id;
          return reply.text;
        }
        if (Date.now() + pollIntervalMs > deadline) throw new BotFatherSilent(waitMs);
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      }
    },
  };
}
