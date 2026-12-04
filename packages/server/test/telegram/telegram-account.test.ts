import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import {
  TelegramAlreadySignedIn,
  TelegramSignInNotWaiting,
  TelegramSignInRefused,
  telegramAccountPath,
  telegramFolder,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import {
  createTelegramAccount,
  type TelegramAccount,
} from '../../src/telegram/telegram-account.ts';
import { tempFolder } from '../temp-folder.ts';
import { type FakeTelegram, fakeTelegram } from './fake-telegram.ts';

interface Setup {
  readonly home: string;
  readonly telegram: FakeTelegram;
  readonly account: TelegramAccount;
  readonly clock: { now: number };
}

function setUp(telegram: FakeTelegram = fakeTelegram(), home = tempFolder('trk-telegram-')): Setup {
  const clock = { now: 1_000_000 };
  const account = createTelegramAccount({
    home,
    connect: telegram.connect,
    now: () => clock.now,
    checkWaitMs: 1000,
  });
  return { home, telegram, account, clock };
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
    const home = tempFolder('trk-telegram-');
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
});
