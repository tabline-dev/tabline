import { type TelegramAccountSummary, TelegramRequestFailed } from '@tracker/core';
import { Api, TelegramClient } from 'telegram';
import { FloodWaitError, RPCError } from 'telegram/errors/index.js';
import { Logger, LogLevel } from 'telegram/extensions/Logger.js';
import { computeCheck } from 'telegram/Password.js';
import { StringSession } from 'telegram/sessions/index.js';
import type { TelegramConnection, TelegramCredentials } from './telegram-connection.ts';

const connectDeadlineMs = 15_000;

export interface GramJsClient {
  readonly client: TelegramClient;
  readonly session: StringSession;
}

export async function openGramJsClient(
  credentials: TelegramCredentials,
  session: string,
): Promise<GramJsClient> {
  const stringSession = new StringSession(session);
  const client = new TelegramClient(stringSession, credentials.apiId, credentials.apiHash, {
    connectionRetries: 2,
    floodSleepThreshold: 0,
    baseLogger: new Logger(LogLevel.NONE),
  });
  try {
    const connected = await withinDeadline(client.connect(), connectDeadlineMs);
    if (!connected) throw new TelegramRequestFailed('UNREACHABLE');
  } catch (error) {
    await destroyQuietly(client);
    throw error instanceof RPCError
      ? requestFailureOf(error)
      : new TelegramRequestFailed('UNREACHABLE');
  }
  return { client, session: stringSession };
}

export async function connectGramJs(
  credentials: TelegramCredentials,
  session: string,
): Promise<TelegramConnection> {
  const { client, session: stringSession } = await openGramJsClient(credentials, session);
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
    currentUser: () => translatingFailures(async () => summaryOfUser(await client.getMe())),
    logOut: () =>
      translatingFailures(async () => {
        await client.invoke(new Api.auth.LogOut());
      }),
    savedSession: () => stringSession.save(),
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

export async function translatingFailures<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof RPCError) throw requestFailureOf(error);
    throw error;
  }
}

function requestFailureOf(error: RPCError): TelegramRequestFailed {
  return new TelegramRequestFailed(
    error.errorMessage,
    error instanceof FloodWaitError ? error.seconds : null,
  );
}

async function withinDeadline<T>(work: Promise<T>, deadlineMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new TelegramRequestFailed('UNREACHABLE'));
    }, deadlineMs);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function destroyQuietly(client: TelegramClient): Promise<void> {
  try {
    await client.destroy();
  } catch {
    return;
  }
}
