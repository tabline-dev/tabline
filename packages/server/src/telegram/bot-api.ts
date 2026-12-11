import { openAsBlob } from 'node:fs';
import { basename } from 'node:path';
import type { ProxySetting } from '@tracker/core';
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
}

export class BotApiRefused extends Error {}

export function botApiOf(env: NodeJS.ProcessEnv, boardProxy: ProxySetting | null): BotApi {
  const base = env['TRK_TELEGRAM_BOT_API_URL'] ?? defaultBotApiUrl;
  const proxy = telegramProxyOf(boardProxy, env, new URL(base).hostname);
  const post = posterThrough(proxy, boardProxy !== null);
  const call = async (token: string, method: string, form: FormData) => {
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
    if (response.ok && isOkAnswer(answer)) return;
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

function isOkAnswer(answer: unknown): boolean {
  return typeof answer === 'object' && answer !== null && 'ok' in answer && answer.ok === true;
}

function descriptionOf(answer: unknown): string | null {
  if (typeof answer !== 'object' || answer === null || !('description' in answer)) return null;
  return typeof answer.description === 'string' ? answer.description : null;
}
