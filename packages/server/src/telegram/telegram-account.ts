import {
  type TelegramAccountSummary,
  TelegramAlreadySignedIn,
  TelegramRequestFailed,
  TelegramSignedOut,
  TelegramSignInNotWaiting,
  TelegramSignInRefused,
  type TelegramState,
  TelegramUnreachable,
} from '@tracker/core';
import {
  deleteTelegramAccount,
  readTelegramAccount,
  type StoredTelegramAccount,
  writeTelegramAccount,
} from './account-file.ts';
import type { BotFather } from './bot-father.ts';
import type {
  TelegramConnection,
  TelegramConnector,
  TelegramCredentials,
} from './telegram-connection.ts';
import { proxyRefusedCredentialsMessage, telegramUnreachableMessage } from './telegram-proxy.ts';

export const sessionCheckIntervalMs = 60_000;
export const defaultSessionCheckWaitMs = 3000;
export const defaultIdleCloseMs = 60_000;

export interface TelegramDeadlines {
  readonly signInMs: number;
  readonly checkMs: number;
  readonly closeMs: number;
}

export const defaultTelegramDeadlines: TelegramDeadlines = {
  signInMs: 30_000,
  checkMs: 15_000,
  closeMs: 3000,
};

const expiredSessionCodes = new Set([
  'AUTH_KEY_UNREGISTERED',
  'AUTH_KEY_INVALID',
  'SESSION_REVOKED',
  'SESSION_EXPIRED',
  'USER_DEACTIVATED',
  'USER_DEACTIVATED_BAN',
]);

export interface SignInRequest extends TelegramCredentials {
  readonly phone: string;
}

export interface TelegramAccountStatus {
  readonly state: TelegramState;
  readonly account: TelegramAccountSummary | null;
}

export interface TelegramAccount {
  readonly status: () => Promise<TelegramAccountStatus>;
  readonly startSignIn: (request: SignInRequest) => Promise<void>;
  readonly submitCode: (code: string) => Promise<void>;
  readonly submitPassword: (password: string) => Promise<void>;
  readonly cancelSignIn: () => Promise<void>;
  readonly disconnect: () => Promise<void>;
  readonly checkStoredSession: () => Promise<void>;
  readonly readyAccount: () => StoredTelegramAccount | null;
  readonly withBotFather: <T>(work: (botFather: BotFather) => Promise<T>) => Promise<T>;
  readonly startBot: (username: string, startParam: string) => Promise<void>;
  readonly close: () => Promise<void>;
}

export interface TelegramAccountOptions {
  readonly home: string;
  readonly connect: TelegramConnector;
  readonly proxy?: () => URL | null;
  readonly logFailure: (error: unknown) => void;
  readonly now?: () => number;
  readonly checkWaitMs?: number;
  readonly deadlines?: TelegramDeadlines;
  readonly idleCloseMs?: number;
}

interface SharedConnection {
  readonly session: string;
  readonly proxy: string | null;
  readonly connection: TelegramConnection;
}

interface LoginInProgress {
  readonly connection: TelegramConnection;
  readonly proxy: URL | null;
  readonly request: SignInRequest;
  readonly phoneCodeHash: string;
  stage: 'awaiting-code' | 'awaiting-password';
}

export function createTelegramAccount(options: TelegramAccountOptions): TelegramAccount {
  const { home, logFailure } = options;
  const now = options.now ?? Date.now;
  const checkWaitMs = options.checkWaitMs ?? defaultSessionCheckWaitMs;
  const deadlines = options.deadlines ?? defaultTelegramDeadlines;
  const closeQuietly = (connection: TelegramConnection) =>
    quietly(() => withinDeadline(connection.close(), deadlines.closeMs));
  const proxyNow = options.proxy ?? (() => null);
  const connect = (
    credentials: TelegramCredentials,
    session: string,
    deadlineMs: number,
    proxy: URL | null,
  ) => connectWithin(() => options.connect(credentials, session, proxy), deadlineMs, closeQuietly);
  let login: LoginInProgress | null = null;
  let sendingCode: { readonly request: SignInRequest; readonly sending: Promise<void> } | null =
    null;
  let expiredSession: string | null = null;
  let lastCheckAt: number | null = null;
  let runningCheck: Promise<void> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let sessionQueue: Promise<unknown> = Promise.resolve();
  let shared: SharedConnection | null = null;
  let sharedProxy: URL | null = null;
  let idleTimer: NodeJS.Timeout | undefined;
  const idleCloseMs = options.idleCloseMs ?? defaultIdleCloseMs;

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = queue.catch(() => undefined).then(work);
    queue = turn;
    return turn;
  };

  const abandonLogin = async () => {
    const abandoned = login;
    login = null;
    if (abandoned !== null) await closeQuietly(abandoned.connection);
  };

  const requireStillCurrent = (current: LoginInProgress) => {
    if (login !== current) {
      throw new TelegramSignInNotWaiting(current.stage === 'awaiting-code' ? 'code' : 'password');
    }
  };

  const finishLogin = async (current: LoginInProgress, user: TelegramAccountSummary) => {
    requireStillCurrent(current);
    const { apiId, apiHash } = current.request;
    writeTelegramAccount(home, {
      apiId,
      apiHash,
      session: current.connection.savedSession(),
      ...user,
    });
    expiredSession = null;
    lastCheckAt = now();
    await abandonLogin();
  };

  const loginWaitingFor = (stage: LoginInProgress['stage']): LoginInProgress => {
    if (login?.stage !== stage) {
      throw new TelegramSignInNotWaiting(stage === 'awaiting-code' ? 'code' : 'password');
    }
    return login;
  };

  const logUnexpected = (error: unknown) => {
    if (!(error instanceof TelegramRequestFailed)) logFailure(error);
  };

  const refusingInPlainWords = async <T>(
    proxy: URL | null,
    request: () => Promise<T>,
  ): Promise<T> => {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof TelegramRequestFailed)) throw error;
      if (error.code === 'UNREACHABLE') logFailure(error.cause ?? error);
      throw new TelegramSignInRefused(plainReasonOf(error, proxy));
    }
  };

  const signInStep = <T>(proxy: URL | null, request: () => Promise<T>) =>
    refusingInPlainWords(proxy, () => withinDeadline(request(), deadlines.signInMs));

  const dropShared = async () => {
    clearTimeout(idleTimer);
    const dropped = shared;
    shared = null;
    if (dropped !== null) await closeQuietly(dropped.connection);
  };

  const inSessionTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = sessionQueue.catch(() => undefined).then(work);
    sessionQueue = turn;
    return turn;
  };

  const connectionFor = async (stored: StoredTelegramAccount) => {
    const proxy = proxyNow();
    const proxyKey = proxy?.href ?? null;
    if (shared?.session === stored.session && shared.proxy === proxyKey) return shared.connection;
    await dropShared();
    sharedProxy = proxy;
    const connection = await connect(stored, stored.session, deadlines.checkMs, proxy);
    shared = { session: stored.session, proxy: proxyKey, connection };
    return connection;
  };

  const closeWhenIdle = () => {
    clearTimeout(idleTimer);
    if (shared === null) return;
    idleTimer = setTimeout(() => {
      void inSessionTurn(dropShared);
    }, idleCloseMs);
    idleTimer.unref();
  };

  const onSharedConnection = <T>(
    stored: StoredTelegramAccount,
    work: (connection: TelegramConnection) => Promise<T>,
  ): Promise<T> =>
    inSessionTurn(async () => {
      clearTimeout(idleTimer);
      try {
        return await work(await connectionFor(stored));
      } catch (error) {
        if (error instanceof TelegramRequestFailed) {
          if (expiredSessionCodes.has(error.code)) expiredSession = stored.session;
          if (error.waitSeconds === null) await dropShared();
        }
        throw error;
      } finally {
        closeWhenIdle();
      }
    });

  const checkSession = async (stored: StoredTelegramAccount) => {
    try {
      await onSharedConnection(stored, (connection) =>
        withinDeadline(connection.currentUser(), deadlines.checkMs),
      );
      if (expiredSession === stored.session) expiredSession = null;
    } catch (error) {
      logUnexpected(error);
    }
  };

  const readyAccount = () => {
    if (login !== null) return null;
    const stored = readTelegramAccount(home);
    return stored === null || expiredSession === stored.session ? null : stored;
  };

  const onReadyConnection = <T>(work: (connection: TelegramConnection) => Promise<T>) => {
    const stored = readyAccount();
    if (stored === null) return Promise.reject(new TelegramSignedOut());
    return onSharedConnection(stored, work).catch((error: unknown) => {
      if (error instanceof TelegramRequestFailed && error.code === 'UNREACHABLE') {
        throw new TelegramUnreachable(telegramUnreachableMessage(sharedProxy), { cause: error });
      }
      if (
        error instanceof TelegramRequestFailed &&
        error.code === 'PROXY_REFUSED' &&
        sharedProxy !== null
      ) {
        throw new TelegramUnreachable(proxyRefusedCredentialsMessage(sharedProxy), {
          cause: error,
        });
      }
      throw error;
    });
  };

  const startCheck = (stored: StoredTelegramAccount): Promise<void> => {
    if (runningCheck === null) {
      lastCheckAt = now();
      runningCheck = checkSession(stored).finally(() => {
        runningCheck = null;
      });
    }
    return runningCheck;
  };

  const checkIsDue = () => lastCheckAt === null || now() - lastCheckAt >= sessionCheckIntervalMs;

  const waitLeftForRunningCheck = () =>
    runningCheck === null || lastCheckAt === null ? 0 : lastCheckAt + checkWaitMs - now();

  return {
    status: async () => {
      if (login !== null) return { state: login.stage, account: null };
      const stored = readTelegramAccount(home);
      if (stored === null) return { state: 'signed-out', account: null };
      if (checkIsDue()) startCheck(stored).catch(() => undefined);
      const waitLeft = waitLeftForRunningCheck();
      if (runningCheck !== null && waitLeft > 0) await within(runningCheck, waitLeft);
      return {
        state: expiredSession === stored.session ? 'session-expired' : 'signed-in',
        account: summaryOf(stored),
      };
    },
    startSignIn: (request) => {
      if (sendingCode !== null) {
        return sameSignIn(sendingCode.request, request)
          ? sendingCode.sending
          : Promise.reject(new TelegramSignInRefused(stillSendingCode));
      }
      const sending = inTurn(async () => {
        const stored = readTelegramAccount(home);
        if (stored !== null && expiredSession !== stored.session) {
          throw new TelegramAlreadySignedIn();
        }
        await abandonLogin();
        const proxy = proxyNow();
        const connection = await refusingInPlainWords(proxy, () =>
          connect(request, '', deadlines.signInMs, proxy),
        );
        try {
          const phoneCodeHash = await signInStep(proxy, () => connection.sendCode(request.phone));
          login = { connection, proxy, request, phoneCodeHash, stage: 'awaiting-code' };
        } catch (error) {
          await closeQuietly(connection);
          throw error;
        }
      }).finally(() => {
        sendingCode = null;
      });
      sendingCode = { request, sending };
      return sending;
    },
    submitCode: (code) =>
      inTurn(async () => {
        const current = loginWaitingFor('awaiting-code');
        const outcome = await signInStep(current.proxy, () =>
          current.connection.signIn(current.request.phone, current.phoneCodeHash, code),
        );
        if (outcome === 'password-needed') {
          requireStillCurrent(current);
          current.stage = 'awaiting-password';
          return;
        }
        await finishLogin(current, outcome);
      }),
    submitPassword: (password) =>
      inTurn(async () => {
        const current = loginWaitingFor('awaiting-password');
        const user = await signInStep(current.proxy, () =>
          current.connection.checkPassword(password),
        );
        await finishLogin(current, user);
      }),
    cancelSignIn: abandonLogin,
    disconnect: async () => {
      await abandonLogin();
      const stored = readTelegramAccount(home);
      deleteTelegramAccount(home);
      expiredSession = null;
      lastCheckAt = null;
      clearTimeout(idleTimer);
      const sharedBefore = shared;
      shared = null;
      const taken =
        sharedBefore?.session === stored?.session ? sharedBefore?.connection : undefined;
      if (sharedBefore !== null && taken === undefined) await closeQuietly(sharedBefore.connection);
      if (stored === null) return;
      try {
        const connection =
          taken ?? (await connect(stored, stored.session, deadlines.checkMs, proxyNow()));
        try {
          await withinDeadline(connection.logOut(), deadlines.checkMs);
        } finally {
          await closeQuietly(connection);
        }
      } catch (error) {
        logUnexpected(error);
      }
    },
    checkStoredSession: async () => {
      const stored = readTelegramAccount(home);
      if (stored !== null) await startCheck(stored);
    },
    readyAccount,
    withBotFather: (work) => onReadyConnection((connection) => work(connection.botFather())),
    startBot: (username, startParam) =>
      onReadyConnection((connection) => connection.startBot(username, startParam)),
    close: async () => {
      await abandonLogin();
      await dropShared();
    },
  };
}

const stillSendingCode = 'Telegram is still sending a login code. Wait for it to arrive.';

function sameSignIn(sent: SignInRequest, asked: SignInRequest): boolean {
  return sent.apiId === asked.apiId && sent.apiHash === asked.apiHash && sent.phone === asked.phone;
}

function summaryOf(stored: StoredTelegramAccount): TelegramAccountSummary {
  return { userId: stored.userId, username: stored.username, phone: stored.phone };
}

async function within(work: Promise<void>, waitMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, waitMs);
  });
  try {
    await Promise.race([work.catch(() => undefined), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function withinDeadline<T>(work: Promise<T>, deadlineMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new TelegramRequestFailed('UNREACHABLE', null, {
          cause: new Error(`Telegram did not answer within ${String(deadlineMs)} ms`),
        }),
      );
    }, deadlineMs);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function connectWithin(
  open: () => Promise<TelegramConnection>,
  deadlineMs: number,
  closeLate: (connection: TelegramConnection) => Promise<void>,
): Promise<TelegramConnection> {
  let gaveUp = false;
  const connecting = open().then(async (connection) => {
    if (gaveUp) await closeLate(connection);
    return connection;
  });
  try {
    return await withinDeadline(connecting, deadlineMs);
  } catch (error) {
    gaveUp = true;
    connecting.catch(() => undefined);
    throw error;
  }
}

async function quietly(work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch {
    return;
  }
}

const plainReasons: Readonly<Record<string, string>> = {
  API_ID_INVALID:
    'Telegram does not accept this api_id and api_hash. Copy them again from my.telegram.org.',
  API_ID_PUBLISHED_FLOOD:
    'Telegram does not accept this api_id and api_hash. Copy them again from my.telegram.org.',
  PHONE_NUMBER_INVALID:
    'Telegram does not know this phone number. Write it with the country code, like +15550001111.',
  PHONE_NUMBER_BANNED: 'Telegram has banned this phone number.',
  PHONE_NUMBER_FLOOD: 'Telegram has sent too many codes to this number. Try again later.',
  PHONE_CODE_INVALID: 'The code is wrong. Check it and try again.',
  PHONE_CODE_EMPTY: 'The code is wrong. Check it and try again.',
  PHONE_CODE_EXPIRED: 'The code has expired. Start signing in again to get a new one.',
  PASSWORD_HASH_INVALID: 'The password is wrong. Try again.',
  PHONE_NUMBER_UNOCCUPIED: 'This phone number has no Telegram account.',
};

function plainReasonOf(error: TelegramRequestFailed, proxy: URL | null): string {
  if (error.code === 'UNREACHABLE') return telegramUnreachableMessage(proxy);
  if (error.code === 'PROXY_REFUSED' && proxy !== null)
    return proxyRefusedCredentialsMessage(proxy);
  if (error.waitSeconds !== null) {
    return `Telegram asks to wait ${String(error.waitSeconds)} seconds before trying again.`;
  }
  return plainReasons[error.code] ?? `Telegram refused: ${error.code}.`;
}
