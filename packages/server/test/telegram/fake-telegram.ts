import { type TelegramAccountSummary, TelegramRequestFailed } from '@tracker/core';
import type { BotFather } from '../../src/telegram/bot-father.ts';
import type {
  TelegramConnection,
  TelegramConnector,
  TelegramCredentials,
} from '../../src/telegram/telegram-connection.ts';

export interface FakeTelegramWorld {
  apiId: number;
  phone: string;
  code: string;
  password: string | null;
  user: TelegramAccountSummary;
  revokedSessions: Set<string>;
  unreachable: boolean;
  proxyRefused: boolean;
  readonly loggedOutSessions: string[];
  readonly currentUserChecks: string[];
  openConnections: number;
  mostOpenConnections: number;
  stuck: Set<StuckCall>;
  botFather: BotFather | null;
  readonly connectProxies: (string | null)[];
  readonly startedBots: string[];
  onStartBot: ((username: string, startParam: string) => void) | null;
}

export type StuckCall = 'connect' | 'sendCode' | 'signIn' | 'currentUser' | 'logOut' | 'close';

const never = <T>(): Promise<T> => new Promise<T>(() => undefined);

const unreachable = (cause: string) =>
  new TelegramRequestFailed('UNREACHABLE', null, { cause: new Error(cause) });

export interface FakeTelegram {
  readonly world: FakeTelegramWorld;
  readonly connect: TelegramConnector;
}

export function fakeTelegram(overrides: Partial<FakeTelegramWorld> = {}): FakeTelegram {
  const world: FakeTelegramWorld = {
    apiId: 12345,
    phone: '+15550001111',
    code: '24680',
    password: null,
    user: { userId: '777000123', username: 'ada', phone: '15550001111' },
    revokedSessions: new Set(),
    unreachable: false,
    proxyRefused: false,
    loggedOutSessions: [],
    currentUserChecks: [],
    openConnections: 0,
    mostOpenConnections: 0,
    stuck: new Set(),
    botFather: null,
    connectProxies: [],
    startedBots: [],
    onStartBot: null,
    ...overrides,
  };
  let sessionCount = 0;
  const connect: TelegramConnector = (credentials, session, proxy) => {
    world.connectProxies.push(proxy === null ? null : proxy.href);
    if (world.proxyRefused) return Promise.reject(new TelegramRequestFailed('PROXY_REFUSED'));
    if (world.unreachable) return Promise.reject(unreachable('connect ECONNREFUSED'));
    if (world.stuck.has('connect')) return never();
    world.openConnections += 1;
    world.mostOpenConnections = Math.max(world.mostOpenConnections, world.openConnections);
    return Promise.resolve(
      fakeConnection(world, credentials, session, () => {
        sessionCount += 1;
        return `fake-session-${String(sessionCount)}`;
      }),
    );
  };
  return { world, connect };
}

function fakeConnection(
  world: FakeTelegramWorld,
  credentials: TelegramCredentials,
  initialSession: string,
  nextSession: () => string,
): TelegramConnection {
  let session = initialSession;
  let waitingForPassword = false;
  const refuseWrongApi = () => {
    if (credentials.apiId !== world.apiId) throw new TelegramRequestFailed('API_ID_INVALID');
  };
  const authorize = (): TelegramAccountSummary => {
    session = nextSession();
    return world.user;
  };
  return {
    sendCode: (phone) => {
      if (world.stuck.has('sendCode')) return never();
      refuseWrongApi();
      if (phone !== world.phone) throw new TelegramRequestFailed('PHONE_NUMBER_INVALID');
      return Promise.resolve('fake-phone-code-hash');
    },
    signIn: (phone, phoneCodeHash, code) => {
      if (world.stuck.has('signIn')) return never();
      refuseWrongApi();
      if (phone !== world.phone || phoneCodeHash !== 'fake-phone-code-hash') {
        throw new TelegramRequestFailed('PHONE_CODE_EXPIRED');
      }
      if (code !== world.code) throw new TelegramRequestFailed('PHONE_CODE_INVALID');
      if (world.password !== null) {
        waitingForPassword = true;
        return Promise.resolve('password-needed');
      }
      return Promise.resolve(authorize());
    },
    checkPassword: (password) => {
      if (!waitingForPassword) throw new TelegramRequestFailed('AUTH_KEY_UNREGISTERED');
      if (password !== world.password) throw new TelegramRequestFailed('PASSWORD_HASH_INVALID');
      return Promise.resolve(authorize());
    },
    currentUser: () => {
      world.currentUserChecks.push(session);
      if (world.stuck.has('currentUser')) return never();
      if (world.unreachable) return Promise.reject(unreachable('socket closed'));
      if (world.revokedSessions.has(session)) {
        return Promise.reject(new TelegramRequestFailed('AUTH_KEY_UNREGISTERED'));
      }
      return Promise.resolve(world.user);
    },
    logOut: () => {
      if (world.stuck.has('logOut')) return never();
      if (world.unreachable) return Promise.reject(unreachable('socket closed'));
      world.loggedOutSessions.push(session);
      return Promise.resolve();
    },
    savedSession: () => session,
    startBot: (username, startParam) => {
      if (world.unreachable) return Promise.reject(unreachable('socket closed'));
      world.startedBots.push(`${username} ${startParam}`);
      world.onStartBot?.(username, startParam);
      return Promise.resolve();
    },
    botFather: () => {
      if (world.botFather === null) throw new Error('Tests never reach BotFather');
      return world.botFather;
    },
    close: () => {
      world.openConnections -= 1;
      if (world.stuck.has('close')) return never();
      return Promise.resolve();
    },
  };
}
