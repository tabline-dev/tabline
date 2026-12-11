import { type TelegramAccountSummary, TelegramRequestFailed } from '@tracker/core';
import { Api, HttpProxyTransport, SocksTransport, TelegramClient, type Transport } from 'teleproto';
import { RPCError } from 'teleproto/errors';
import { Logger, LogLevel } from 'teleproto/extensions/Logger';
import { generateRandomBigInt } from 'teleproto/Helpers';
import { computeCheck } from 'teleproto/Password';
import { StringSession } from 'teleproto/sessions';
import type { BotFather } from './bot-father.ts';
import { conversationalBotFather } from './bot-father.ts';
import type { TelegramConnection, TelegramCredentials } from './telegram-connection.ts';
import { botFatherMessagesOf, polledBotFatherChat } from './teleproto-bot-father.ts';
import {
  destroyQuietly,
  failureOf,
  translatingFailures,
  withinDeadline,
} from './teleproto-requests.ts';

const connectDeadlineMs = 15_000;
const checkDeadlineMs = 15_000;
const proxyHandshakeSeconds = 10;

export interface TeleprotoClient {
  readonly client: TelegramClient;
  readonly session: StringSession;
}

export function teleprotoTransportOf(proxy: URL): Transport {
  const host = proxy.hostname.replace(/^\[(.*)\]$/, '$1');
  const credentials =
    proxy.username === ''
      ? {}
      : { username: decodedOrRaw(proxy.username), password: decodedOrRaw(proxy.password) };
  if (proxy.protocol.startsWith('socks')) {
    return new SocksTransport({
      host,
      port: proxy.port === '' ? 1080 : Number(proxy.port),
      version: proxy.protocol.startsWith('socks4') ? 4 : 5,
      timeout: proxyHandshakeSeconds,
      ...credentials,
    });
  }
  const tls = proxy.protocol === 'https:';
  return new HttpProxyTransport({
    host,
    port: proxy.port === '' ? (tls ? 443 : 80) : Number(proxy.port),
    tls,
    timeout: proxyHandshakeSeconds,
    ...credentials,
  });
}

function decodedOrRaw(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function openTeleprotoClient(
  credentials: TelegramCredentials,
  session: string,
  proxy: URL | null,
): Promise<TeleprotoClient> {
  const stringSession = new StringSession(session);
  const client = new TelegramClient(stringSession, credentials.apiId, credentials.apiHash, {
    connectionRetries: 2,
    reconnectRetries: 2,
    requestRetries: 2,
    floodSleepThreshold: 0,
    baseLogger: new Logger(LogLevel.NONE),
    ...(proxy === null ? {} : { transport: teleprotoTransportOf(proxy) }),
  });
  try {
    const connected = await withinDeadline(client.connect(), connectDeadlineMs);
    if (!connected) {
      throw new TelegramRequestFailed('UNREACHABLE', null, {
        cause: new Error('teleproto could not open a connection to Telegram'),
      });
    }
  } catch (error) {
    await destroyQuietly(client);
    throw failureOf(error);
  }
  return { client, session: stringSession };
}

export async function connectTeleproto(
  credentials: TelegramCredentials,
  session: string,
  proxy: URL | null,
): Promise<TelegramConnection> {
  const { client, session: stringSession } = await openTeleprotoClient(credentials, session, proxy);
  let botFather: BotFather | null = null;
  return {
    sendCode: (phone) =>
      translatingFailures(async () => (await client.sendCode(credentials, phone)).phoneCodeHash),
    signIn: (phone, phoneCodeHash, code) =>
      translatingFailures(async () => {
        try {
          const result = await client.invoke(
            new Api.auth.SignIn({ phoneNumber: phone, phoneCodeHash, phoneCode: code }),
          );
          return summaryOfAuthorization(result);
        } catch (error) {
          if (error instanceof RPCError && error.errorMessage === 'SESSION_PASSWORD_NEEDED') {
            return 'password-needed';
          }
          throw error;
        }
      }),
    checkPassword: (password) =>
      translatingFailures(async () => {
        const passwordSettings = await client.invoke(new Api.account.GetPassword());
        const proof = await computeCheck(passwordSettings, password);
        return summaryOfAuthorization(
          await client.invoke(new Api.auth.CheckPassword({ password: proof })),
        );
      }),
    currentUser: () =>
      translatingFailures(async () => summaryOfUser(await client.getMe()), checkDeadlineMs),
    logOut: () =>
      translatingFailures(async () => {
        await client.invoke(new Api.auth.LogOut());
      }),
    savedSession: () => stringSession.save(),
    startBot: (username, startParam) =>
      translatingFailures(async () => {
        const bot = await client.getInputEntity(username);
        await client.invoke(
          new Api.messages.StartBot({
            bot,
            peer: bot,
            randomId: generateRandomBigInt(),
            startParam,
          }),
        );
      }),
    botFather: () => {
      botFather ??= conversationalBotFather(polledBotFatherChat(botFatherMessagesOf(client)));
      return botFather;
    },
    close: () => destroyQuietly(client),
  };
}

function summaryOfAuthorization(result: Api.auth.TypeAuthorization): TelegramAccountSummary {
  if (!(result instanceof Api.auth.Authorization)) {
    throw new TelegramRequestFailed('PHONE_NUMBER_UNOCCUPIED');
  }
  return summaryOfUser(result.user);
}

function summaryOfUser(user: Api.TypeUser): TelegramAccountSummary {
  if (!(user instanceof Api.User)) throw new TelegramRequestFailed('USER_EMPTY');
  return {
    userId: user.id.toString(),
    username: user.username ?? user.usernames?.[0]?.username ?? null,
    phone: user.phone ?? null,
  };
}
