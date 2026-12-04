import {
  type TelegramAccountSummary,
  TelegramAlreadySignedIn,
  TelegramRequestFailed,
  TelegramSignInNotWaiting,
  TelegramSignInRefused,
  type TelegramState,
} from '@tracker/core';
import {
  deleteTelegramAccount,
  readTelegramAccount,
  type StoredTelegramAccount,
  writeTelegramAccount,
} from './account-file.ts';
import type {
  TelegramConnection,
  TelegramConnector,
  TelegramCredentials,
} from './telegram-connection.ts';

export const sessionCheckIntervalMs = 60_000;
export const defaultSessionCheckWaitMs = 3000;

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
  readonly disconnect: () => Promise<void>;
  readonly checkStoredSession: () => Promise<void>;
  readonly close: () => Promise<void>;
}

export interface TelegramAccountOptions {
  readonly home: string;
  readonly connect: TelegramConnector;
  readonly now?: () => number;
  readonly checkWaitMs?: number;
}

interface LoginInProgress {
  readonly connection: TelegramConnection;
  readonly request: SignInRequest;
  readonly phoneCodeHash: string;
  stage: 'awaiting-code' | 'awaiting-password';
}

export function createTelegramAccount(options: TelegramAccountOptions): TelegramAccount {
  const { home, connect } = options;
  const now = options.now ?? Date.now;
  const checkWaitMs = options.checkWaitMs ?? defaultSessionCheckWaitMs;
  let login: LoginInProgress | null = null;
  let expiredSession: string | null = null;
  let lastCheckAt: number | null = null;
  let runningCheck: Promise<void> | null = null;
  let queue: Promise<unknown> = Promise.resolve();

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

  const finishLogin = async (current: LoginInProgress, user: TelegramAccountSummary) => {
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

  const checkSession = async (stored: StoredTelegramAccount) => {
    lastCheckAt = now();
    let connection: TelegramConnection | null = null;
    try {
      connection = await connect(stored, stored.session);
      await connection.currentUser();
      if (expiredSession === stored.session) expiredSession = null;
    } catch (error) {
      if (error instanceof TelegramRequestFailed && expiredSessionCodes.has(error.code)) {
        expiredSession = stored.session;
      }
    } finally {
      if (connection !== null) await closeQuietly(connection);
    }
  };

  const startCheck = (stored: StoredTelegramAccount): Promise<void> => {
    runningCheck ??= checkSession(stored).finally(() => {
      runningCheck = null;
    });
    return runningCheck;
  };

  const checkIsDue = () => lastCheckAt === null || now() - lastCheckAt >= sessionCheckIntervalMs;

  return {
    status: async () => {
      if (login !== null) return { state: login.stage, account: null };
      const stored = readTelegramAccount(home);
      if (stored === null) return { state: 'signed-out', account: null };
      if (checkIsDue() || runningCheck !== null) await within(startCheck(stored), checkWaitMs);
      return {
        state: expiredSession === stored.session ? 'session-expired' : 'signed-in',
        account: summaryOf(stored),
      };
    },
    startSignIn: (request) =>
      inTurn(async () => {
        const stored = readTelegramAccount(home);
        if (stored !== null && expiredSession !== stored.session) {
          throw new TelegramAlreadySignedIn();
        }
        await abandonLogin();
        const connection = await refusingInPlainWords(() => connect(request, ''));
        try {
          const phoneCodeHash = await refusingInPlainWords(() =>
            connection.sendCode(request.phone),
          );
          login = { connection, request, phoneCodeHash, stage: 'awaiting-code' };
        } catch (error) {
          await closeQuietly(connection);
          throw error;
        }
      }),
    submitCode: (code) =>
      inTurn(async () => {
        const current = loginWaitingFor('awaiting-code');
        const outcome = await refusingInPlainWords(() =>
          current.connection.signIn(current.request.phone, current.phoneCodeHash, code),
        );
        if (outcome === 'password-needed') {
          current.stage = 'awaiting-password';
          return;
        }
        await finishLogin(current, outcome);
      }),
    submitPassword: (password) =>
      inTurn(async () => {
        const current = loginWaitingFor('awaiting-password');
        const user = await refusingInPlainWords(() => current.connection.checkPassword(password));
        await finishLogin(current, user);
      }),
    disconnect: () =>
      inTurn(async () => {
        await abandonLogin();
        const stored = readTelegramAccount(home);
        if (stored !== null) await logOutQuietly(connect, stored);
        deleteTelegramAccount(home);
        expiredSession = null;
        lastCheckAt = null;
      }),
    checkStoredSession: async () => {
      const stored = readTelegramAccount(home);
      if (stored !== null) await startCheck(stored);
    },
    close: () => inTurn(abandonLogin),
  };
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
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function closeQuietly(connection: TelegramConnection): Promise<void> {
  try {
    await connection.close();
  } catch {
    return;
  }
}

async function logOutQuietly(
  connect: TelegramConnector,
  stored: StoredTelegramAccount,
): Promise<void> {
  let connection: TelegramConnection | null = null;
  try {
    connection = await connect(stored, stored.session);
    await connection.logOut();
  } catch {
    return;
  } finally {
    if (connection !== null) await closeQuietly(connection);
  }
}

async function refusingInPlainWords<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof TelegramRequestFailed) {
      throw new TelegramSignInRefused(plainReasonOf(error));
    }
    throw error;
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
  UNREACHABLE: 'Could not reach Telegram. Check the internet connection and try again.',
};

function plainReasonOf(error: TelegramRequestFailed): string {
  if (error.waitSeconds !== null) {
    return `Telegram asks to wait ${String(error.waitSeconds)} seconds before trying again.`;
  }
  return plainReasons[error.code] ?? `Telegram refused: ${error.code}.`;
}
