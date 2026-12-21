import { openAsBlob } from 'node:fs';
import { basename } from 'node:path';
import type { BotMenuCommand, ProxySetting } from '@tracker/core';
import { fetchThroughProxy, type Poster, ProxyRefusedTunnel } from './proxied-fetch.ts';
import {
  proxyRefusedCredentialsMessage,
  shownProxyUrl,
  telegramProxyOf,
  telegramUnreachableMessage,
} from './telegram-proxy.ts';

export const botUploadLimitBytes = 50 * 1024 * 1024;
export const botUploadLimitText = '50 MB';

const defaultBotApiUrl = 'https://api.telegram.org';
const requestTimeoutMs = 10 * 60_000;

export interface BotApi {
  readonly sendDocument: (
    token: string,
    chatId: string,
    path: string,
    caption: string,
  ) => Promise<void>;
  readonly sendMessage: (token: string, chatId: string, text: string) => Promise<void>;
  readonly getUpdates: (
    token: string,
    offset: number | null,
    waitSeconds: number,
  ) => Promise<readonly BotUpdate[]>;
  readonly getPrivateChatCommands: (token: string) => Promise<readonly BotMenuCommand[]>;
  readonly setPrivateChatCommands: (
    token: string,
    commands: readonly BotMenuCommand[],
  ) => Promise<void>;
}

const privateChats = JSON.stringify({ type: 'all_private_chats' });

export interface BotUpdate {
  readonly updateId: number;
  readonly text: string | null;
}

export function withoutToken(text: string, token: string): string {
  return text.replaceAll(token, '<token>').replaceAll(encodeURIComponent(token), '<token>');
}

export class BotApiRefused extends Error {}

export function botApiOf(env: NodeJS.ProcessEnv, boardProxy: ProxySetting | null): BotApi {
  const base = env['TABLINE_TELEGRAM_BOT_API_URL'] ?? defaultBotApiUrl;
  const proxy = telegramProxyOf(boardProxy, env, new URL(base).hostname);
  const post = posterThrough(proxy, boardProxy !== null);
  const call = async (token: string, method: string, form: FormData): Promise<unknown> => {
    let response: Response;
    try {
      response = await post(`${base}/bot${token}/${method}`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch (error) {
      if (error instanceof BotApiRefused) throw error;
      throw new BotApiRefused(unreachableMessage(proxy, error), { cause: error });
    }
    const answer: unknown = await response.json().catch(() => null);
    if (response.ok && isOkAnswer(answer)) return answer.result;
    throw new BotApiRefused(
      descriptionOf(answer) ?? `Telegram answered ${String(response.status)}`,
    );
  };
  return {
    sendDocument: async (token, chatId, path, caption) => {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('caption', caption);
      form.append('document', await openAsBlob(path), basename(path));
      await call(token, 'sendDocument', form);
    },
    sendMessage: async (token, chatId, text) => {
      const form = new FormData();
      form.append('chat_id', chatId);
      form.append('text', text);
      await call(token, 'sendMessage', form);
    },
    getUpdates: async (token, offset, waitSeconds) => {
      const form = new FormData();
      if (offset !== null) form.append('offset', String(offset));
      form.append('timeout', String(waitSeconds));
      return updatesIn(await call(token, 'getUpdates', form));
    },
    getPrivateChatCommands: async (token) => {
      const form = new FormData();
      form.append('scope', privateChats);
      return commandsIn(await call(token, 'getMyCommands', form));
    },
    setPrivateChatCommands: async (token, commands) => {
      const form = new FormData();
      form.append('scope', privateChats);
      form.append('commands', JSON.stringify(commands));
      await call(token, 'setMyCommands', form);
    },
  };
}

function unreachableMessage(proxy: URL | null, error: unknown): string {
  if (proxy !== null && error instanceof ProxyRefusedTunnel && error.status === 407) {
    return proxyRefusedCredentialsMessage(proxy);
  }
  return telegramUnreachableMessage(proxy);
}

function posterThrough(proxy: URL | null, fromBoard: boolean): Poster {
  if (proxy === null) return fetch;
  if (proxy.protocol.startsWith('socks')) {
    if (!fromBoard) return fetch;
    return () =>
      Promise.reject(
        new BotApiRefused(
          `Telegram bots cannot send through the SOCKS proxy ${shownProxyUrl(proxy)}; set an HTTP proxy in Settings > Network > Proxy.`,
        ),
      );
  }
  return fetchThroughProxy(proxy);
}

function isOkAnswer(answer: unknown): answer is { readonly ok: true; readonly result?: unknown } {
  return typeof answer === 'object' && answer !== null && 'ok' in answer && answer.ok === true;
}

function updatesIn(result: unknown): BotUpdate[] {
  if (!Array.isArray(result)) return [];
  return result.flatMap((update: unknown) => {
    if (typeof update !== 'object' || update === null || !('update_id' in update)) return [];
    const updateId = update.update_id;
    if (typeof updateId !== 'number') return [];
    return [{ updateId, text: messageTextOf(update) }];
  });
}

function commandsIn(result: unknown): BotMenuCommand[] {
  if (!Array.isArray(result)) return [];
  return result.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return [];
    if (!('command' in entry) || !('description' in entry)) return [];
    const { command, description } = entry;
    return typeof command === 'string' && typeof description === 'string'
      ? [{ command, description }]
      : [];
  });
}

function messageTextOf(update: object): string | null {
  if (!('message' in update)) return null;
  const { message } = update;
  if (typeof message !== 'object' || message === null || !('text' in message)) return null;
  return typeof message.text === 'string' ? message.text : null;
}

function descriptionOf(answer: unknown): string | null {
  if (typeof answer !== 'object' || answer === null || !('description' in answer)) return null;
  return typeof answer.description === 'string' ? answer.description : null;
}
