import { statSync } from 'node:fs';
import { hostname } from 'node:os';
import { accountFilePath, isPro, readAccountFile, writeAccountFile } from '@tracker/core/account';
import type { AccountView } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { keyFingerprintOf } from '../src/account.ts';
import { type FakeCloud, startFakeCloud } from './fake-cloud.ts';
import { isolatedEnv, startTestServer, type TestServer, tempHome } from './harness.ts';
import { configureRemote, enrolledRelay, tunnelOf } from './relay-harness.ts';

interface AccountBoard {
  readonly board: TestServer;
  readonly cloud: FakeCloud;
  readonly env: NodeJS.ProcessEnv;
}

async function accountBoard(
  extraEnv: NodeJS.ProcessEnv = {},
  home: string = tempHome(),
): Promise<AccountBoard> {
  const cloud = await startFakeCloud();
  const env = { ...isolatedEnv(), TABLINE_CLOUD_URL: cloud.url, ...extraEnv };
  const board = await startTestServer({ home, env });
  return { board, cloud, env };
}

async function signedInBoard(extraEnv: NodeJS.ProcessEnv = {}): Promise<AccountBoard> {
  const ready = await accountBoard(extraEnv);
  await ready.board.api('POST', '/api/account/sign-in', { email: 'ann@example.com' });
  const verified = await ready.board.api('POST', '/api/account/verify', { code: '123456' });
  expect(verified.status).toBe(200);
  return ready;
}

async function accountOf(board: TestServer, refresh = false): Promise<AccountView> {
  const { status, body } = await board.api('GET', `/api/account${refresh ? '?refresh=1' : ''}`);
  expect(status).toBe(200);
  return body as AccountView;
}

describe('the board account while signed out', () => {
  it('answers that the board is signed out of the cloud it would use', async () => {
    const { board, cloud } = await accountBoard();
    expect(await accountOf(board)).toEqual({
      signedIn: false,
      email: null,
      plan: 'free',
      proUntil: null,
      plans: [],
      payments: [],
      sessions: [],
      cloudUrl: cloud.url,
      cloudKey: null,
      offline: false,
      pendingEmail: null,
      viewer: 'local',
    });
    expect(cloud.requests).toEqual([]);
  });

  it('uses the production cloud when nothing else is set', async () => {
    const board = await startTestServer({ env: { ...isolatedEnv(), TABLINE_CLOUD_URL: '' } });
    expect((await accountOf(board)).cloudUrl).toBe('https://cloud.tabline.tech');
  });

  it('uses the cloud named in account.json', async () => {
    const home = tempHome();
    writeAccountFile(home, {
      cloudUrl: 'https://cloud.self.example',
      publicKey: null,
      token: null,
      entitlement: null,
      lastMe: null,
    });
    const board = await startTestServer({ home, env: { ...isolatedEnv(), TABLINE_CLOUD_URL: '' } });
    expect((await accountOf(board)).cloudUrl).toBe('https://cloud.self.example');
  });
});

describe('signing the board in', () => {
  it('asks the cloud to email a code and remembers the address', async () => {
    const { board, cloud } = await accountBoard();
    const { status, body } = await board.api('POST', '/api/account/sign-in', {
      email: ' ann@example.com ',
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ signedIn: false, pendingEmail: 'ann@example.com' });
    expect(cloud.requests).toEqual([
      {
        method: 'POST',
        path: '/v1/sign-in',
        authorization: undefined,
        body: { email: 'ann@example.com' },
      },
    ]);
  });

  it('signs in with the code, trusts the cloud key on first use and keeps the account private', async () => {
    const { board, cloud, env } = await signedInBoard();
    const verify = cloud.requests.find((request) => request.path === '/v1/sign-in/verify');
    expect(verify?.body).toEqual({
      email: 'ann@example.com',
      code: '123456',
      deviceName: `Tabline on ${hostname()}`,
    });
    const account = await accountOf(board);
    expect(account).toMatchObject({
      signedIn: true,
      email: 'ann@example.com',
      plan: 'trial',
      proUntil: '2099-01-24T12:00:00.000Z',
      cloudKey: keyFingerprintOf(cloud.publicKey),
      pendingEmail: null,
    });
    expect(account.plans).toHaveLength(3);
    expect(account.payments).toHaveLength(1);
    expect(account.sessions).toHaveLength(2);
    expect(statSync(accountFilePath(board.home)).mode & 0o777).toBe(0o600);
    const stored = readAccountFile(board.home);
    expect(stored).toMatchObject({
      cloudUrl: cloud.url,
      publicKey: cloud.publicKey,
      token: cloud.token,
    });
    expect(isPro(new Date(), board.home, env)).toBe(true);
  });

  it('uses the key from TABLINE_CLOUD_PUBLIC_KEY instead of asking the cloud', async () => {
    const pinned = (await startFakeCloud()).publicKey;
    const { board, cloud, env } = await signedInBoard({ TABLINE_CLOUD_PUBLIC_KEY: pinned });
    expect(cloud.requests.some((request) => request.path === '/v1/public-key')).toBe(false);
    expect((await accountOf(board)).cloudKey).toBe(keyFingerprintOf(pinned));
    expect(isPro(new Date(), board.home, env)).toBe(false);
  });

  it('passes on the cloud message for a wrong code and needs a code to be asked first', async () => {
    const { board } = await accountBoard();
    expect(await board.api('POST', '/api/account/verify', { code: '123456' })).toEqual({
      status: 400,
      body: { error: 'Ask for a code first' },
    });
    await board.api('POST', '/api/account/sign-in', { email: 'ann@example.com' });
    expect(await board.api('POST', '/api/account/verify', { code: '654321' })).toEqual({
      status: 400,
      body: { error: 'The code is wrong or has expired' },
    });
    expect(await board.api('POST', '/api/account/verify', { code: 'abc' })).toEqual({
      status: 400,
      body: { error: 'Enter the 6-digit code from the email' },
    });
    expect((await accountOf(board)).signedIn).toBe(false);
  });

  it('refreshes the account from the cloud when the board starts', async () => {
    const home = tempHome();
    const first = await signedInBoard();
    const stored = readAccountFile(first.board.home);
    if (stored === null) throw new Error('No account was stored');
    writeAccountFile(home, { ...stored, lastMe: null });
    first.cloud.plan = 'pro';
    const { board } = await accountBoard({ TABLINE_CLOUD_URL: first.cloud.url }, home);
    await vi.waitFor(async () => {
      expect(await accountOf(board)).toMatchObject({ email: 'ann@example.com', plan: 'pro' });
    });
  });
});

describe('the signed-in board', () => {
  it('refreshes the plan on demand', async () => {
    const { board, cloud } = await signedInBoard();
    cloud.plan = 'pro';
    expect((await accountOf(board)).plan).toBe('trial');
    expect((await accountOf(board, true)).plan).toBe('pro');
  });

  it('keeps the last known account and says it is offline when the cloud is unreachable', async () => {
    const { board, cloud } = await signedInBoard();
    cloud.unreachable = true;
    expect(await accountOf(board, true)).toMatchObject({
      signedIn: true,
      email: 'ann@example.com',
      plan: 'trial',
      offline: true,
    });
    expect(await board.api('POST', '/api/account/buy', { planId: 'pro-1m' })).toEqual({
      status: 503,
      body: { error: 'The cloud is unreachable; try again later' },
    });
    cloud.unreachable = false;
    expect((await accountOf(board, true)).offline).toBe(false);
  });

  it('keeps the last known account when the cloud fails', async () => {
    const { board, cloud } = await signedInBoard();
    cloud.failing = true;
    expect(await accountOf(board, true)).toMatchObject({ signedIn: true, offline: true });
    expect(await board.api('POST', '/api/account/buy', { planId: 'pro-1m' })).toEqual({
      status: 502,
      body: { error: 'The cloud could not do that right now; try again later' },
    });
  });

  it('starts a payment and answers where to pay', async () => {
    const { board, cloud } = await signedInBoard();
    expect(await board.api('POST', '/api/account/buy', { planId: 'pro-1m' })).toEqual({
      status: 200,
      body: { confirmationUrl: 'https://yoomoney.ru/checkout/payments/v2/contract?orderId=x' },
    });
    expect(cloud.requests.at(-1)).toMatchObject({
      path: '/v1/payments',
      authorization: `Bearer ${cloud.token}`,
      body: { planId: 'pro-1m' },
    });
    expect(await board.api('POST', '/api/account/buy', { planId: 'pro-2m' })).toEqual({
      status: 400,
      body: { error: 'Unknown plan' },
    });
  });

  it('revokes another signed-in board', async () => {
    const { board } = await signedInBoard();
    const { status, body } = await board.api('DELETE', '/api/account/sessions/2');
    expect(status).toBe(200);
    expect((body as AccountView).sessions?.map((session) => session.id)).toEqual([1]);
    expect(await board.api('DELETE', '/api/account/sessions/9')).toEqual({
      status: 400,
      body: { error: 'No such session' },
    });
  });

  it('signs out and forgets the token but keeps the cloud and its key', async () => {
    const { board, cloud, env } = await signedInBoard();
    const { status, body } = await board.api('POST', '/api/account/sign-out');
    expect(status).toBe(200);
    expect(body).toMatchObject({ signedIn: false, email: null, plan: 'free' });
    expect(cloud.revokedToken).toBe(true);
    expect(readAccountFile(board.home)).toMatchObject({
      cloudUrl: cloud.url,
      publicKey: cloud.publicKey,
      token: null,
      entitlement: null,
      lastMe: null,
    });
    expect(isPro(new Date(), board.home, env)).toBe(false);
  });

  it('signs out locally even when the cloud is unreachable', async () => {
    const { board, cloud } = await signedInBoard();
    cloud.unreachable = true;
    expect((await board.api('POST', '/api/account/sign-out')).status).toBe(200);
    expect((await accountOf(board)).signedIn).toBe(false);
  });

  it('counts as signed out once the cloud no longer knows its token', async () => {
    const { board, cloud } = await signedInBoard();
    cloud.revokedToken = true;
    expect(await accountOf(board, true)).toMatchObject({ signedIn: false, email: null });
  });
});

describe('a board whose cloud changed', () => {
  it('counts as signed out and never sends the old token to the new cloud', async () => {
    const first = await signedInBoard();
    await first.board.close();
    const other = await startFakeCloud();
    const env = { ...isolatedEnv(), TABLINE_CLOUD_URL: other.url };
    const board = await startTestServer({ home: first.board.home, env });
    expect(await accountOf(board, true)).toMatchObject({
      signedIn: false,
      email: null,
      cloudUrl: other.url,
      cloudKey: null,
    });
    expect(other.requests.filter((request) => request.authorization !== undefined)).toEqual([]);
    expect(isPro(new Date(), board.home, env)).toBe(false);
    await board.api('POST', '/api/account/sign-in', { email: 'ann@example.com' });
    await board.api('POST', '/api/account/verify', { code: '123456' });
    expect(other.requests.some((request) => request.path === '/v1/public-key')).toBe(true);
    expect(readAccountFile(board.home)).toMatchObject({
      cloudUrl: other.url,
      publicKey: other.publicKey,
    });
    expect(isPro(new Date(), board.home, env)).toBe(true);
  });

  it('refuses a cloud address over plain http outside the loopback', async () => {
    const { board, cloud } = await accountBoard({ TABLINE_CLOUD_URL: 'http://cloud.example' });
    expect(await board.api('POST', '/api/account/sign-in', { email: 'ann@example.com' })).toEqual({
      status: 400,
      body: { error: 'The cloud address http://cloud.example must use https' },
    });
    expect(cloud.requests).toEqual([]);
  });
});

describe('signing out during a refresh', () => {
  it('wins over the refresh that was in flight', async () => {
    const { board, cloud, env } = await signedInBoard();
    let release: (() => void) | undefined;
    cloud.meGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const arrived = cloud.meArrived();
    const refreshing = accountOf(board, true);
    await arrived;
    expect((await board.api('POST', '/api/account/sign-out')).status).toBe(200);
    release?.();
    expect((await refreshing).signedIn).toBe(false);
    expect(readAccountFile(board.home)).toMatchObject({
      token: null,
      entitlement: null,
      lastMe: null,
    });
    expect(isPro(new Date(), board.home, env)).toBe(false);
  });
});

describe('the device name', () => {
  it('can be set with TABLINE_DEVICE_NAME', async () => {
    const { cloud } = await signedInBoard({ TABLINE_DEVICE_NAME: 'work laptop' });
    const verify = cloud.requests.find((request) => request.path === '/v1/sign-in/verify');
    expect(verify?.body).toMatchObject({ deviceName: 'work laptop' });
  });
});

describe('joining a waitlist from the board', () => {
  it('sends the typed address to the cloud as a board sign-up without signing in', async () => {
    const { board, cloud } = await accountBoard();
    expect(
      await board.api('POST', '/api/account/waitlist', {
        email: ' Bob@Example.com ',
        consent: true,
      }),
    ).toEqual({ status: 200, body: { joined: true, email: 'bob@example.com', plan: 'pro' } });
    expect(cloud.requests).toEqual([
      {
        method: 'POST',
        path: '/v1/waitlist',
        authorization: undefined,
        body: { email: 'Bob@Example.com', plan: 'pro', source: 'board', consent: true },
      },
    ]);
  });

  it('needs an address while signed out and asks the cloud nothing', async () => {
    const { board, cloud } = await accountBoard();
    expect(
      await board.api('POST', '/api/account/waitlist', { email: '  ', consent: true }),
    ).toEqual({
      status: 400,
      body: { error: 'Enter your email address' },
    });
    expect(cloud.requests).toEqual([]);
  });

  it('needs a typed address on a signed-in board too, without using the account email', async () => {
    const { board, cloud } = await signedInBoard();
    const asked = cloud.requests.length;
    expect(await board.api('POST', '/api/account/waitlist', {})).toEqual({
      status: 400,
      body: { error: 'Enter your email address' },
    });
    expect(cloud.requests).toHaveLength(asked);
  });

  it('uses another address a signed-in board types', async () => {
    const { board, cloud } = await signedInBoard();
    await board.api('POST', '/api/account/waitlist', { email: 'work@example.com', consent: true });
    expect(cloud.requests.at(-1)?.body).toEqual({
      email: 'work@example.com',
      plan: 'pro',
      source: 'board',
      consent: true,
    });
  });

  it('refuses a sign-up without the ticked consent box and asks the cloud nothing', async () => {
    const { board, cloud } = await accountBoard();
    for (const consent of [undefined, false, 'yes']) {
      expect(
        await board.api('POST', '/api/account/waitlist', { email: 'bob@example.com', consent }),
      ).toEqual({ status: 400, body: { error: 'Agree to the consent text to join the waitlist' } });
    }
    expect(cloud.requests).toEqual([]);
  });

  it('passes on the team plan and refuses any other', async () => {
    const { board, cloud } = await accountBoard();
    await board.api('POST', '/api/account/waitlist', {
      email: 'bob@example.com',
      plan: 'team',
      consent: true,
    });
    expect(cloud.requests.at(-1)?.body).toMatchObject({ plan: 'team' });
    const asked = cloud.requests.length;
    expect(
      await board.api('POST', '/api/account/waitlist', {
        email: 'bob@example.com',
        plan: 'gold',
        consent: true,
      }),
    ).toEqual({ status: 400, body: { error: 'Choose the pro or the team plan' } });
    expect(cloud.requests).toHaveLength(asked);
  });

  it('passes on what the cloud refuses and says when it is unreachable', async () => {
    const { board, cloud } = await accountBoard();
    expect(
      await board.api('POST', '/api/account/waitlist', { email: 'nope', consent: true }),
    ).toEqual({
      status: 400,
      body: { error: 'Enter a valid email address' },
    });
    cloud.waitlistLimited = true;
    expect(
      await board.api('POST', '/api/account/waitlist', { email: 'bob@example.com', consent: true }),
    ).toEqual({
      status: 429,
      body: { error: 'Too many sign-ups from this network; try later' },
    });
    cloud.unreachable = true;
    expect(
      await board.api('POST', '/api/account/waitlist', { email: 'bob@example.com', consent: true }),
    ).toEqual({
      status: 503,
      body: { error: 'The cloud is unreachable; try again later' },
    });
  });
});

describe('the account seen through the relay', () => {
  it('shows the plan without payments or boards, and refuses every change', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const home = tempHome();
    configureRemote(home, relay.url, privateKey);
    const cloud = await startFakeCloud();
    const board = await startTestServer({
      home,
      env: { ...isolatedEnv(), TABLINE_CLOUD_URL: cloud.url },
      admitsRemote: () => true,
    });
    await tunnelOf(board, 'connected');
    await board.api('POST', '/api/account/sign-in', { email: 'ann@example.com' });
    await board.api('POST', '/api/account/verify', { code: '123456' });
    const { body: pairing } = await board.api('POST', '/api/remote/pairing');
    const claim = await fetch(`${relay.url}/api/remote/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: (pairing as { code: string }).code, name: 'iPhone Safari' }),
    });
    const { token } = (await claim.json()) as { token: string };
    const remote = (method: string, path: string, body?: unknown) =>
      fetch(`${relay.url}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const asked = cloud.requests.length;
    const seen = await remote('GET', '/api/account?refresh=1');
    expect(cloud.requests).toHaveLength(asked);
    expect(seen.status).toBe(200);
    const view = (await seen.json()) as AccountView;
    expect(view).toMatchObject({ signedIn: true, plan: 'trial', viewer: 'remote' });
    expect(view.payments).toBeUndefined();
    expect(view.sessions).toBeUndefined();
    for (const [method, path, body] of [
      ['POST', '/api/account/sign-in', { email: 'eve@example.com' }],
      ['POST', '/api/account/verify', { code: '123456' }],
      ['POST', '/api/account/buy', { planId: 'pro-1m' }],
      ['POST', '/api/account/waitlist', { email: 'eve@example.com' }],
      ['DELETE', '/api/account/sessions/2', undefined],
      ['POST', '/api/account/sign-out', {}],
    ] as const) {
      const refused = await remote(method, path, body);
      expect(refused.status).toBe(403);
      expect(await refused.json()).toEqual({ error: "Only on the board's own machine" });
    }
    expect((await accountOf(board)).signedIn).toBe(true);
  });
});
