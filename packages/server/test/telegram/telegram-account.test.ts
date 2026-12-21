import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import {
  TelegramAlreadySignedIn,
  TelegramRequestFailed,
  TelegramSignedOut,
  TelegramSignInNotWaiting,
  TelegramSignInRefused,
  TelegramUnreachable,
  telegramAccountPath,
  telegramFolder,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import {
  createTelegramAccount,
  type TelegramAccount,
} from '../../src/telegram/telegram-account.ts';
import type { TelegramConnector } from '../../src/telegram/telegram-connection.ts';
import { tempFolder } from '../temp-folder.ts';
import { fakeBotFather } from './fake-bot-father.ts';
import { type FakeTelegram, fakeTelegram } from './fake-telegram.ts';

interface Setup {
  readonly home: string;
  readonly telegram: FakeTelegram;
  readonly account: TelegramAccount;
  readonly clock: { now: number };
  readonly failures: unknown[];
}

const shortDeadlines = { signInMs: 40, checkMs: 40, closeMs: 20 };

const directlyOutOfReach =
  'Could not reach Telegram directly. This network may block Telegram; set a proxy in Settings > Network > Proxy.';

function setUp(
  telegram: FakeTelegram = fakeTelegram(),
  home = tempFolder('tabline-telegram-'),
  proxy: URL | null = null,
  proxyNow: () => URL | null = () => proxy,
): Setup {
  const clock = { now: 1_000_000 };
  const failures: unknown[] = [];
  const account = createTelegramAccount({
    home,
    connect: telegram.connect,
    proxy: proxyNow,
    logFailure: (error) => {
      failures.push(error);
    },
    now: () => clock.now,
    checkWaitMs: 1000,
    deadlines: shortDeadlines,
  });
  return { home, telegram, account, clock, failures };
}

const credentials = { apiId: 12345, apiHash: 'abc123hash', phone: '+15550001111' };

async function signIn(setup: Setup): Promise<void> {
  await setup.account.startSignIn(credentials);
  await setup.account.submitCode(setup.telegram.world.code);
}

function storedAccount(home: string): Record<string, unknown> {
  return JSON.parse(readFileSync(telegramAccountPath(home), 'utf8')) as Record<string, unknown>;
}

function mode(path: string): number {
  return statSync(path).mode & 0o777;
}

describe('Telegram account', () => {
  it('is signed out when no account file exists', async () => {
    const { account } = setUp();
    expect(await account.status()).toEqual({ state: 'signed-out', account: null });
  });

  it('signs in with the code Telegram sent and stores the session readable only by the owner', async () => {
    const setup = setUp();
    await setup.account.startSignIn(credentials);
    expect(await setup.account.status()).toEqual({ state: 'awaiting-code', account: null });
    await setup.account.submitCode('24680');
    expect(await setup.account.status()).toEqual({
      state: 'signed-in',
      account: { userId: '777000123', username: 'ada', phone: '15550001111' },
    });
    expect(storedAccount(setup.home)).toEqual({
      apiId: 12345,
      apiHash: 'abc123hash',
      session: 'fake-session-1',
      userId: '777000123',
      username: 'ada',
      phone: '15550001111',
    });
    expect(mode(telegramFolder(setup.home))).toBe(0o700);
    expect(mode(telegramAccountPath(setup.home))).toBe(0o600);
  });

  it('closes the login connection once signed in', async () => {
    const setup = setUp();
    await signIn(setup);
    expect(setup.telegram.world.openConnections).toBe(0);
  });

  it('keeps waiting for the code after a wrong one and says why in plain words', async () => {
    const setup = setUp();
    await setup.account.startSignIn(credentials);
    await expect(setup.account.submitCode('11111')).rejects.toThrow(
      new TelegramSignInRefused('The code is wrong. Check it and try again.'),
    );
    expect((await setup.account.status()).state).toBe('awaiting-code');
    await setup.account.submitCode('24680');
    expect((await setup.account.status()).state).toBe('signed-in');
  });

  it('asks for the two-step password when the account has one', async () => {
    const setup = setUp(fakeTelegram({ password: 'correct horse' }));
    await setup.account.startSignIn(credentials);
    await setup.account.submitCode('24680');
    expect(await setup.account.status()).toEqual({ state: 'awaiting-password', account: null });
    expect(existsSync(telegramAccountPath(setup.home))).toBe(false);
    await expect(setup.account.submitPassword('wrong')).rejects.toThrow(
      new TelegramSignInRefused('The password is wrong. Try again.'),
    );
    expect((await setup.account.status()).state).toBe('awaiting-password');
    await setup.account.submitPassword('correct horse');
    expect((await setup.account.status()).state).toBe('signed-in');
  });

  it('never stores the code or the password', async () => {
    const setup = setUp(fakeTelegram({ password: 'correct horse' }));
    await setup.account.startSignIn(credentials);
    await setup.account.submitCode('24680');
    await setup.account.submitPassword('correct horse');
    const file = readFileSync(telegramAccountPath(setup.home), 'utf8');
    expect(file).not.toContain('24680');
    expect(file).not.toContain('correct horse');
  });

  it('stays signed out when Telegram refuses the api id', async () => {
    const setup = setUp();
    await expect(setup.account.startSignIn({ ...credentials, apiId: 999 })).rejects.toThrow(
      new TelegramSignInRefused(
        'Telegram does not accept this api_id and api_hash. Copy them again from my.telegram.org.',
      ),
    );
    expect((await setup.account.status()).state).toBe('signed-out');
    expect(setup.telegram.world.openConnections).toBe(0);
  });

  it('refuses a code or a password when no sign-in waits for one', async () => {
    const setup = setUp();
    await expect(setup.account.submitCode('24680')).rejects.toThrow(TelegramSignInNotWaiting);
    await setup.account.startSignIn(credentials);
    await expect(setup.account.submitPassword('secret')).rejects.toThrow(TelegramSignInNotWaiting);
  });

  it('refuses to start signing in while an account is signed in', async () => {
    const setup = setUp();
    await signIn(setup);
    await expect(setup.account.startSignIn(credentials)).rejects.toThrow(TelegramAlreadySignedIn);
  });

  it('replaces a login in progress when signing in starts again', async () => {
    const setup = setUp();
    await setup.account.startSignIn(credentials);
    await setup.account.startSignIn(credentials);
    expect(setup.telegram.world.openConnections).toBe(1);
    await setup.account.submitCode('24680');
    expect((await setup.account.status()).state).toBe('signed-in');
  });

  it('disconnects by logging the session out and deleting the account file', async () => {
    const setup = setUp();
    await signIn(setup);
    await setup.account.disconnect();
    expect(setup.telegram.world.loggedOutSessions).toEqual(['fake-session-1']);
    expect(existsSync(telegramAccountPath(setup.home))).toBe(false);
    expect(await setup.account.status()).toEqual({ state: 'signed-out', account: null });
    expect(setup.telegram.world.openConnections).toBe(0);
  });

  it('deletes the account file on disconnect even when Telegram cannot be reached', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.unreachable = true;
    await setup.account.disconnect();
    expect(existsSync(telegramAccountPath(setup.home))).toBe(false);
  });

  it('abandons a login in progress on disconnect', async () => {
    const setup = setUp();
    await setup.account.startSignIn(credentials);
    await setup.account.disconnect();
    expect((await setup.account.status()).state).toBe('signed-out');
    expect(setup.telegram.world.openConnections).toBe(0);
  });

  it('reports an expired session and keeps the file until the user signs in again', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.revokedSessions.add('fake-session-1');
    setup.clock.now += 60_000;
    expect(await setup.account.status()).toEqual({
      state: 'session-expired',
      account: { userId: '777000123', username: 'ada', phone: '15550001111' },
    });
    expect(existsSync(telegramAccountPath(setup.home))).toBe(true);
    await signIn(setup);
    expect(await setup.account.status()).toMatchObject({ state: 'signed-in' });
    expect(storedAccount(setup.home)['session']).toBe('fake-session-2');
  });

  it('checks the stored session at most once a minute', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.clock.now += 60_000;
    await setup.account.status();
    await setup.account.status();
    setup.clock.now += 59_000;
    await setup.account.status();
    expect(setup.telegram.world.currentUserChecks).toEqual(['fake-session-1']);
    setup.clock.now += 1000;
    await setup.account.status();
    expect(setup.telegram.world.currentUserChecks).toHaveLength(2);
  });

  it('checks a stored session when the board starts', async () => {
    const telegram = fakeTelegram();
    const home = tempFolder('tabline-telegram-');
    mkdirSync(telegramFolder(home), { recursive: true, mode: 0o700 });
    writeFileSync(
      telegramAccountPath(home),
      JSON.stringify({
        apiId: 12345,
        apiHash: 'abc123hash',
        session: 'stored-session',
        userId: '777000123',
        username: 'ada',
        phone: '15550001111',
      }),
      { mode: 0o600 },
    );
    telegram.world.revokedSessions.add('stored-session');
    const { account } = setUp(telegram, home);
    await account.checkStoredSession();
    expect(telegram.world.currentUserChecks).toEqual(['stored-session']);
    expect((await account.status()).state).toBe('session-expired');
    expect(telegram.world.currentUserChecks).toHaveLength(1);
  });

  it('keeps a session signed in when Telegram cannot be reached to check it', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.unreachable = true;
    setup.clock.now += 60_000;
    expect((await setup.account.status()).state).toBe('signed-in');
  });

  it('forgets a login in progress when the board closes', async () => {
    const setup = setUp();
    await setup.account.startSignIn(credentials);
    await setup.account.close();
    expect(setup.telegram.world.openConnections).toBe(0);
  });

  it('gives up on a sign-in request Telegram never answers and lets the next request through', async () => {
    const setup = setUp();
    setup.telegram.world.stuck.add('sendCode');
    await expect(setup.account.startSignIn(credentials)).rejects.toThrow(
      new TelegramSignInRefused(directlyOutOfReach),
    );
    setup.telegram.world.stuck.clear();
    await setup.account.startSignIn(credentials);
    expect((await setup.account.status()).state).toBe('awaiting-code');
  });

  it('gives up on a connection that never opens', async () => {
    const setup = setUp();
    setup.telegram.world.stuck.add('connect');
    await expect(setup.account.startSignIn(credentials)).rejects.toThrow(TelegramSignInRefused);
    expect((await setup.account.status()).state).toBe('signed-out');
  });

  it('says Telegram is out of reach in plain words when the connection fails', async () => {
    const setup = setUp();
    setup.telegram.world.unreachable = true;
    await expect(setup.account.startSignIn(credentials)).rejects.toThrow(
      new TelegramSignInRefused(directlyOutOfReach),
    );
  });

  it('connects through the proxy that applies to Telegram', async () => {
    const setup = setUp(fakeTelegram(), undefined, new URL('http://127.0.0.1:10808'));
    await signIn(setup);
    await setup.account.checkStoredSession();
    expect(setup.telegram.world.connectProxies).toEqual([
      'http://127.0.0.1:10808/',
      'http://127.0.0.1:10808/',
    ]);
  });

  it('connects directly when no proxy applies to Telegram', async () => {
    const setup = setUp();
    await setup.account.startSignIn(credentials);
    expect(setup.telegram.world.connectProxies).toEqual([null]);
  });

  it('names the proxy without its credentials when Telegram cannot be reached through it', async () => {
    const setup = setUp(fakeTelegram(), undefined, new URL('http://ann:secret@127.0.0.1:10808'));
    setup.telegram.world.unreachable = true;
    await expect(setup.account.startSignIn(credentials)).rejects.toThrow(
      new TelegramSignInRefused(
        'Could not reach Telegram through the proxy http://127.0.0.1:10808.',
      ),
    );
  });

  it('reconnects when the proxy changed since the shared connection was opened', async () => {
    let proxy: URL | null = new URL('http://127.0.0.1:10808');
    const setup = setUp(fakeTelegram(), undefined, null, () => proxy);
    await signIn(setup);
    await setup.account.checkStoredSession();
    proxy = new URL('http://127.0.0.1:10809');
    setup.clock.now += 10_000_000;
    await setup.account.checkStoredSession();
    expect(setup.telegram.world.connectProxies.slice(-2)).toEqual([
      'http://127.0.0.1:10808/',
      'http://127.0.0.1:10809/',
    ]);
  });

  it('names the proxy the new connection used when BotFather work cannot reach Telegram after the proxy changed', async () => {
    let proxy: URL | null = new URL('http://127.0.0.1:10808');
    const setup = setUp(fakeTelegram(), undefined, null, () => proxy);
    await signIn(setup);
    await setup.account.checkStoredSession();
    proxy = new URL('http://127.0.0.1:10809');
    setup.telegram.world.unreachable = true;
    await expect(setup.account.withBotFather(() => Promise.resolve('never'))).rejects.toThrow(
      new TelegramUnreachable('Could not reach Telegram through the proxy http://127.0.0.1:10809.'),
    );
  });

  it('says the proxy refused the credentials without printing them', async () => {
    const setup = setUp(fakeTelegram(), undefined, new URL('http://ann:secret@127.0.0.1:10808'));
    setup.telegram.world.proxyRefused = true;
    await expect(setup.account.startSignIn(credentials)).rejects.toThrow(
      new TelegramSignInRefused('The proxy http://127.0.0.1:10808 refused the credentials.'),
    );
  });

  it('sends one code when the same sign-in is asked for again while the code is on its way', async () => {
    const setup = setUp();
    const first = setup.account.startSignIn(credentials);
    const second = setup.account.startSignIn(credentials);
    await Promise.all([first, second]);
    expect(setup.telegram.world.connectProxies).toHaveLength(1);
    expect(setup.telegram.world.mostOpenConnections).toBe(1);
    await setup.account.submitCode('24680');
    expect((await setup.account.status()).state).toBe('signed-in');
  });

  it('refuses another sign-in while a code is on its way', async () => {
    const setup = setUp();
    setup.telegram.world.stuck.add('sendCode');
    const first = setup.account.startSignIn(credentials);
    await expect(
      setup.account.startSignIn({ ...credentials, phone: '+15550002222' }),
    ).rejects.toThrow(
      new TelegramSignInRefused('Telegram is still sending a login code. Wait for it to arrive.'),
    );
    await expect(first).rejects.toThrow(TelegramSignInRefused);
    expect(setup.telegram.world.connectProxies).toHaveLength(1);
  });

  it('lets a new sign-in start once the earlier one has failed', async () => {
    const setup = setUp();
    setup.telegram.world.stuck.add('sendCode');
    await expect(setup.account.startSignIn(credentials)).rejects.toThrow(TelegramSignInRefused);
    setup.telegram.world.stuck.clear();
    await setup.account.startSignIn(credentials);
    expect((await setup.account.status()).state).toBe('awaiting-code');
  });

  it('says whether a proxy was used when BotFather work cannot reach Telegram', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.unreachable = true;
    await expect(setup.account.withBotFather(() => Promise.resolve('never'))).rejects.toThrow(
      new TelegramUnreachable(directlyOutOfReach),
    );
  });

  it('makes a session file restored with looser permissions readable only by the owner again', async () => {
    const setup = setUp();
    await signIn(setup);
    chmodSync(telegramFolder(setup.home), 0o755);
    chmodSync(telegramAccountPath(setup.home), 0o644);
    expect((await setup.account.status()).state).toBe('signed-in');
    expect(mode(telegramFolder(setup.home))).toBe(0o700);
    expect(mode(telegramAccountPath(setup.home))).toBe(0o600);
  });

  it('logs why Telegram was out of reach before saying so in plain words', async () => {
    const setup = setUp();
    setup.telegram.world.unreachable = true;
    await expect(setup.account.startSignIn(credentials)).rejects.toThrow(TelegramSignInRefused);
    expect(setup.failures).toEqual([new Error('connect ECONNREFUSED')]);
  });

  it('passes on a failure that is not Telegram refusing or out of reach instead of blaming the network', async () => {
    const telegram = fakeTelegram();
    const bug = new TypeError("Cannot read properties of undefined (reading 'phoneCodeHash')");
    const broken: TelegramConnector = async (given, session, proxy) => ({
      ...(await telegram.connect(given, session, proxy)),
      sendCode: () => Promise.reject(bug),
    });
    const setup = setUp({ world: telegram.world, connect: broken });
    await expect(setup.account.startSignIn(credentials)).rejects.toBe(bug);
    expect((await setup.account.status()).state).toBe('signed-out');
    expect(telegram.world.openConnections).toBe(0);
  });

  it('logs a failure that is not Telegram refusing or out of reach during a background session check', async () => {
    const telegram = fakeTelegram();
    const home = tempFolder('tabline-telegram-');
    await signIn(setUp(telegram, home));
    const bug = new TypeError('user.id.toString is not a function');
    const broken: TelegramConnector = async (given, session, proxy) => ({
      ...(await telegram.connect(given, session, proxy)),
      currentUser: () => Promise.reject(bug),
    });
    const setup = setUp({ world: telegram.world, connect: broken }, home);
    await setup.account.checkStoredSession();
    expect(setup.failures).toEqual([bug]);
    expect((await setup.account.status()).state).toBe('signed-in');
  });

  it('does not log a session check that finds Telegram out of reach', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.unreachable = true;
    await setup.account.checkStoredSession();
    expect(setup.failures).toEqual([]);
  });

  it('disconnects and closes at once while a code request hangs', async () => {
    const setup = setUp();
    await setup.account.startSignIn(credentials);
    setup.telegram.world.stuck.add('signIn');
    const hanging = setup.account.submitCode('24680');
    await new Promise((resolve) => setTimeout(resolve, 5));
    await setup.account.disconnect();
    expect((await setup.account.status()).state).toBe('signed-out');
    await setup.account.close();
    await expect(hanging).rejects.toThrow(TelegramSignInRefused);
  });

  it('does not sign in when the login was abandoned while its code was being checked', async () => {
    const telegram = fakeTelegram();
    const setup = setUp(telegram);
    await setup.account.startSignIn(credentials);
    const submitting = setup.account.submitCode('24680');
    await setup.account.cancelSignIn();
    await expect(submitting).rejects.toThrow(TelegramSignInNotWaiting);
    expect(existsSync(telegramAccountPath(setup.home))).toBe(false);
  });

  it('disconnects promptly when logging out hangs and closing hangs', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.stuck.add('logOut');
    setup.telegram.world.stuck.add('close');
    await setup.account.disconnect();
    expect(existsSync(telegramAccountPath(setup.home))).toBe(false);
  });

  it('ends a session check that hangs and checks again a minute later', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.stuck.add('currentUser');
    setup.clock.now += 60_000;
    expect((await setup.account.status()).state).toBe('signed-in');
    setup.telegram.world.stuck.clear();
    setup.telegram.world.revokedSessions.add('fake-session-1');
    setup.clock.now += 60_000;
    expect((await setup.account.status()).state).toBe('session-expired');
  });

  it('waits for a hanging check only until the wait runs out, not on every status', async () => {
    const telegram = fakeTelegram();
    const signedIn = setUp(telegram);
    await signIn(signedIn);
    const { home } = signedIn;
    telegram.world.stuck.add('currentUser');
    const account = createTelegramAccount({
      home,
      connect: telegram.connect,
      logFailure: () => undefined,
      checkWaitMs: 200,
      deadlines: { signInMs: 10_000, checkMs: 10_000, closeMs: 20 },
    });
    void account.checkStoredSession();
    await new Promise((resolve) => setTimeout(resolve, 210));
    const started = Date.now();
    await account.status();
    await account.status();
    expect(Date.now() - started).toBeLessThan(150);
  });

  it('cancels a login in progress without touching the stored account of an expired session', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.revokedSessions.add('fake-session-1');
    setup.clock.now += 60_000;
    expect((await setup.account.status()).state).toBe('session-expired');
    await setup.account.startSignIn(credentials);
    await setup.account.cancelSignIn();
    expect(existsSync(telegramAccountPath(setup.home))).toBe(true);
    expect((await setup.account.status()).state).toBe('session-expired');
    expect(setup.telegram.world.loggedOutSessions).toEqual([]);
  });

  it('reports the signed-in account as ready without checking it with Telegram', async () => {
    const setup = setUp();
    expect(setup.account.readyAccount()).toBeNull();
    await signIn(setup);
    const checksBefore = setup.telegram.world.currentUserChecks.length;
    expect(setup.account.readyAccount()).toMatchObject({ userId: '777000123' });
    expect(setup.telegram.world.currentUserChecks).toHaveLength(checksBefore);
  });

  it('runs BotFather work and the session check over one shared connection', async () => {
    const setup = setUp();
    await signIn(setup);
    const botFather = fakeBotFather();
    setup.telegram.world.botFather = botFather;
    setup.telegram.world.mostOpenConnections = 0;
    setup.clock.now += 60_000;
    await Promise.all([
      setup.account.withBotFather((bots) => bots.createBot('one', 'tabline_00000001_bot')),
      setup.account.status(),
      setup.account.withBotFather((bots) => bots.createBot('two', 'tabline_00000002_bot')),
    ]);
    expect(botFather.bots.size).toBe(2);
    expect(setup.telegram.world.currentUserChecks).toEqual(['fake-session-1']);
    expect(setup.telegram.world.mostOpenConnections).toBe(1);
    await setup.account.close();
    expect(setup.telegram.world.openConnections).toBe(0);
  });

  it('marks the session expired when BotFather work finds it revoked', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.botFather = fakeBotFather();
    await expect(
      setup.account.withBotFather(() =>
        Promise.reject(new TelegramRequestFailed('AUTH_KEY_UNREGISTERED')),
      ),
    ).rejects.toThrow(TelegramRequestFailed);
    expect(setup.account.readyAccount()).toBeNull();
    expect((await setup.account.status()).state).toBe('session-expired');
    await expect(setup.account.withBotFather(() => Promise.resolve())).rejects.toThrow(
      TelegramSignedOut,
    );
  });

  it('presses Start in a bot over the shared connection', async () => {
    const setup = setUp();
    await signIn(setup);
    setup.telegram.world.mostOpenConnections = 0;
    await setup.account.startBot('tabline_00000001_bot', 'board');
    expect(setup.telegram.world.startedBots).toEqual(['tabline_00000001_bot board']);
    expect(setup.telegram.world.mostOpenConnections).toBe(1);
  });

  it('presses Start in no bot while signed out', async () => {
    const setup = setUp();
    await expect(setup.account.startBot('tabline_00000001_bot', 'board')).rejects.toThrow(
      TelegramSignedOut,
    );
    expect(setup.telegram.world.startedBots).toEqual([]);
  });

  it('closes the shared connection after it has been idle', async () => {
    const telegram = fakeTelegram();
    const home = tempFolder('tabline-telegram-');
    const first = setUp(telegram, home);
    await signIn(first);
    const account = createTelegramAccount({
      home,
      connect: telegram.connect,
      logFailure: () => undefined,
      idleCloseMs: 30,
      deadlines: shortDeadlines,
    });
    telegram.world.botFather = fakeBotFather();
    await account.withBotFather(() => Promise.resolve());
    expect(telegram.world.openConnections).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(telegram.world.openConnections).toBe(0);
  });
});
