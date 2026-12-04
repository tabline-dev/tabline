import { BotFatherRefused } from '@tracker/core';
import type { TelegramClient } from 'telegram';
import { type BotFather, type BotFatherChat, conversationalBotFather } from './bot-father.ts';
import { openGramJsClient, translatingFailures } from './gramjs-connection.ts';
import type { TelegramCredentials } from './telegram-connection.ts';

const botFatherPeer = 'BotFather';

export interface ReplyPolling {
  readonly timeoutMs: number;
  readonly intervalMs: number;
}

const defaultReplyPolling: ReplyPolling = { timeoutMs: 30_000, intervalMs: 700 };

export interface OpenBotFather {
  readonly botFather: BotFather;
  readonly close: () => Promise<void>;
}

export async function openGramJsBotFather(
  credentials: TelegramCredentials,
  session: string,
): Promise<OpenBotFather> {
  const { client } = await openGramJsClient(credentials, session);
  return {
    botFather: conversationalBotFather(gramJsBotFatherChat(client)),
    close: async () => {
      await client.destroy();
    },
  };
}

export function gramJsBotFatherChat(
  client: TelegramClient,
  polling: ReplyPolling = defaultReplyPolling,
): BotFatherChat {
  let readUpToId = 0;
  return {
    send: (text) =>
      translatingFailures(async () => {
        readUpToId = (await client.sendMessage(botFatherPeer, { message: text })).id;
      }),
    sendPhoto: (imagePath) =>
      translatingFailures(async () => {
        readUpToId = (await client.sendFile(botFatherPeer, { file: imagePath })).id;
      }),
    nextReply: () =>
      translatingFailures(async () => {
        const deadline = Date.now() + polling.timeoutMs;
        while (Date.now() < deadline) {
          const messages = await client.getMessages(botFatherPeer, {
            minId: readUpToId,
            limit: 10,
          });
          const reply = messages
            .filter((message) => message.out !== true)
            .sort((first, second) => first.id - second.id)[0];
          if (reply !== undefined) {
            readUpToId = reply.id;
            return reply.message;
          }
          await new Promise((resolve) => setTimeout(resolve, polling.intervalMs));
        }
        throw new BotFatherRefused(`no reply within ${String(polling.timeoutMs / 1000)} seconds`);
      }),
  };
}
