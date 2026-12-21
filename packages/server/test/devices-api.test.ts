import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fullAccess } from '@tracker/core';
import type { Device, ListedDevice, PairingLink } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { launchSession, tmuxAvailable } from '../src/tmux.ts';
import { rawRequest, startTestServer, type TestServer } from './harness.ts';
import {
  boardBehindRelay,
  claim,
  openSocket,
  pairDevice,
  pairingLink,
  refusalStatus,
  remoteFetch,
  socketUrl,
} from './paired-device-harness.ts';
import { fakeTelegram } from './telegram/fake-telegram.ts';
import { tempFolder } from './temp-folder.ts';
import { fakeClaude, privateTmux } from './tmux-harness.ts';

function builtBoard(): string {
  const webRoot = tempFolder('tabline-web-');
  mkdirSync(join(webRoot, 'assets'));
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(webRoot, 'assets', 'app.js'), 'export {};');
  return webRoot;
}

describe('pairing a device by its one-time link', () => {
  it('gives a link on the relay host that expires in five minutes', async () => {
    const { board, relay } = await boardBehindRelay();
    const link = await pairingLink(board);
    expect(link.url).toBe(`${relay.url}/pair#${link.code}`);
    const remainingMs = Date.parse(link.expiresAt) - Date.now();
    expect(remainingMs).toBeGreaterThan(4 * 60_000);
    expect(remainingMs).toBeLessThanOrEqual(5 * 60_000);
  });

  it('refuses a pairing link before remote access is set up', async () => {
    const board = await startTestServer();
    expect(await board.api('POST', '/api/remote/pairing')).toMatchObject({ status: 409 });
  });

  it('pairs a device through the relay, then serves it the API and the change feed', async () => {
    const paired = await boardBehindRelay();
    const token = await pairDevice(paired);
    const cards = await remoteFetch(paired.relay, '/api/cards', token);
    expect(cards.status).toBe(200);
    expect(await cards.json()).toEqual([]);
    const status = await remoteFetch(paired.relay, '/api/remote', token);
    expect(await status.json()).toMatchObject({ viewer: 'remote' });
    const feed = await openSocket(socketUrl(paired.relay, `/events?token=${token}`));
    const changed = new Promise<string>((resolve) => {
      feed.once('message', (data: Buffer) => {
        resolve(data.toString('utf8'));
      });
    });
    await paired.board.api('POST', '/api/projects', { path: '/work/app' });
    expect(await changed).toBe('changed');
  });

  it('accepts a code only once', async () => {
    const paired = await boardBehindRelay();
    const { code } = await pairingLink(paired.board);
    expect((await claim(paired.relay, code)).status).toBe(200);
    const again = await claim(paired.relay, code);
    expect(again.status).toBe(403);
    expect(await again.json()).toEqual({
      error:
        "This pairing link was already used or has expired. Ask the board's owner for a new link.",
    });
  });

  it('throttles failed claims after ten but still pairs with a fresh code', async () => {
    const paired = await boardBehindRelay();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await claim(paired.relay, `wrong-${String(attempt)}`)).status).toBe(403);
    }
    expect((await claim(paired.relay, 'wrong-again')).status).toBe(429);
    const { code } = await pairingLink(paired.board);
    expect((await claim(paired.relay, code)).status).toBe(200);
  });

  it('lists a paired device with when it was paired and last seen', async () => {
    const paired = await boardBehindRelay();
    const token = await pairDevice(paired, 'Android Chrome');
    await remoteFetch(paired.relay, '/api/cards', token);
    const { body } = await paired.board.api('GET', '/api/remote/devices');
    expect(body).toEqual([
      {
        id: expect.any(Number) as unknown,
        name: 'Android Chrome',
        createdAt: expect.any(String) as unknown,
        pairedAt: expect.any(String) as unknown,
        lastSeenAt: expect.any(String) as unknown,
        signedOutAt: null,
        permissions: fullAccess,
        linkExpiresAt: null,
      },
    ]);
  });
});

async function onlyDevice(board: TestServer): Promise<ListedDevice> {
  const devices = (await board.api('GET', '/api/remote/devices')).body as ListedDevice[];
  const [device] = devices;
  if (device === undefined || devices.length !== 1) throw new Error('Expected one device');
  return device;
}

describe('a new link for a paired device', () => {
  it('gives a link on the relay host that pairs the same device and retires the old token only when claimed', async () => {
    const paired = await boardBehindRelay();
    const limited = { ...fullAccess, access: 'limited', canCreateSessions: false };
    const token = await pairDevice(paired, 'Санжи', { name: 'Санжи', permissions: limited });
    const device = await onlyDevice(paired.board);
    const { status, body } = await paired.board.api(
      'POST',
      `/api/remote/devices/${String(device.id)}/link`,
    );
    expect(status).toBe(200);
    const link = body as PairingLink;
    expect(link.url).toBe(`${paired.relay.url}/pair?again=1#${link.code}`);
    expect((await onlyDevice(paired.board)).linkExpiresAt).toBe(link.expiresAt);
    expect((await remoteFetch(paired.relay, '/api/cards', token)).status).toBe(200);
    const claimed = await claim(paired.relay, link.code, 'Other browser');
    expect(claimed.status).toBe(200);
    const { token: fresh } = (await claimed.json()) as { token: string };
    expect((await remoteFetch(paired.relay, '/api/cards', token)).status).toBe(401);
    expect((await remoteFetch(paired.relay, '/api/cards', fresh)).status).toBe(200);
    expect(await onlyDevice(paired.board)).toMatchObject({
      id: device.id,
      name: 'Санжи',
      permissions: limited,
      linkExpiresAt: null,
    });
    expect((await claim(paired.relay, link.code)).status).toBe(403);
  });

  it('answers a link for an unknown device with not found', async () => {
    const { board } = await boardBehindRelay();
    expect(await board.api('POST', '/api/remote/devices/42/link')).toMatchObject({ status: 404 });
  });

  it('refuses a link before remote access is set up', async () => {
    const board = await startTestServer();
    expect(await board.api('POST', '/api/remote/devices/1/link')).toMatchObject({ status: 409 });
  });
});

describe('a device signing itself out', () => {
  it('refuses its token from then on and stays listed as signed out, leaving other devices paired', async () => {
    const paired = await boardBehindRelay();
    const token = await pairDevice(paired);
    const other = await pairDevice(paired, 'Tablet');
    const answer = await remoteFetch(paired.relay, '/api/remote/sign-out', token, {
      method: 'POST',
      body: '{}',
    });
    expect(answer.status).toBe(200);
    const refused = await remoteFetch(paired.relay, '/api/cards', token);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toMatchObject({ reason: 'device-not-paired' });
    expect((await remoteFetch(paired.relay, '/api/cards', other)).status).toBe(200);
    const devices = (await paired.board.api('GET', '/api/remote/devices')).body as ListedDevice[];
    expect(devices.map((device) => [device.name, device.signedOutAt !== null])).toEqual([
      ['iPhone Safari', true],
      ['Tablet', false],
    ]);
  });

  it('lets a limited device sign out too', async () => {
    const paired = await boardBehindRelay();
    const limited = { ...fullAccess, access: 'limited' };
    const token = await pairDevice(paired, 'Phone', { name: 'Phone', permissions: limited });
    const answer = await remoteFetch(paired.relay, '/api/remote/sign-out', token, {
      method: 'POST',
      body: '{}',
    });
    expect(answer.status).toBe(200);
    expect((await onlyDevice(paired.board)).signedOutAt).not.toBeNull();
  });

  it('has nothing to sign out on the board machine', async () => {
    const board = await startTestServer();
    expect(await board.api('POST', '/api/remote/sign-out')).toMatchObject({
      status: 400,
      body: { error: 'Only a paired device can sign out' },
    });
  });
});

describe('what the tunnel serves without a device token', () => {
  it('serves the pair page and the app files, but neither the API nor the sockets', async () => {
    const { relay } = await boardBehindRelay({ webRoot: builtBoard() });
    const pairPage = await fetch(`${relay.url}/pair`);
    expect(pairPage.status).toBe(200);
    expect(await pairPage.text()).toContain('id="root"');
    expect((await fetch(`${relay.url}/`)).status).toBe(200);
    expect((await fetch(`${relay.url}/assets/app.js`)).status).toBe(200);
    expect((await fetch(`${relay.url}/somewhere-else`)).status).toBe(401);
    expect((await fetch(`${relay.url}/api/cards`)).status).toBe(403);
    expect((await fetch(`${relay.url}/api/remote`)).status).toBe(403);
    expect(await refusalStatus(socketUrl(relay, '/events'))).toBe(403);
    expect(await refusalStatus(socketUrl(relay, '/term?target=tabline-00000000'))).toBe(403);
  });

  it('keeps the board token useless through the tunnel', async () => {
    const paired = await boardBehindRelay();
    expect((await remoteFetch(paired.relay, '/api/cards', paired.board.token)).status).toBe(403);
    expect(
      await refusalStatus(socketUrl(paired.relay, `/events?token=${paired.board.token}`)),
    ).toBe(403);
  });
});

describe('path tricks through the tunnel without a device token', () => {
  const refusedStatuses = [400, 401, 403];

  it.each([
    ['GET', '/api/cards/'],
    ['GET', '/%61pi/cards'],
    ['GET', '/API/cards'],
    ['GET', '/Api/remote/devices'],
    ['GET', '/api%2fcards'],
    ['GET', '/api%2Fcards'],
    ['GET', '/assets/..%2fapi/cards'],
    ['GET', '/assets/../api/cards'],
    ['GET', '/api\\cards'],
    ['GET', '/api;/cards'],
    ['GET', '/api/cards;x'],
    ['GET', '/%2e%2e/%2e%2e/etc/passwd'],
    ['GET', '/assets/%2e%2e/%2e%2e/remote.json'],
    ['GET', '/assets/..%2f..%2findex.html%2f..%2f..%2fremote.json'],
    ['GET', '/somewhere-else'],
    ['HEAD', '/api/cards'],
    ['OPTIONS', '/api/cards'],
    ['POST', '/assets/app.js'],
    ['POST', '/pair'],
    ['PUT', '/'],
    ['DELETE', '/assets/app.js'],
    ['POST', '/api/remote/claim/'],
    ['GET', '/api/remote/claim'],
  ])('refuses %s %s', async (method, path) => {
    const { relay } = await boardBehindRelay({ webRoot: builtBoard() });
    const answer = await rawRequest(relay.url, { method, path });
    expect(refusedStatuses).toContain(answer.status);
  });

  it('refuses the board token in the query or the header on any route', async () => {
    const { relay, board } = await boardBehindRelay({ webRoot: builtBoard() });
    const paths = [
      `/api/cards?token=${board.token}`,
      `/%61pi/cards?token=${board.token}`,
      `/api/remote/devices?token=${board.token}`,
    ];
    for (const path of paths) {
      expect(refusedStatuses).toContain((await rawRequest(relay.url, { path })).status);
      expect(refusedStatuses).toContain(
        (await rawRequest(relay.url, { path, headers: { authorization: `Bearer ${board.token}` } }))
          .status,
      );
    }
  });

  it.each([
    '/events',
    '/events/',
    '/%65vents',
    '/EVENTS',
    '/term?target=tabline-00000000',
    '/%74erm?target=tabline-00000000',
    '/assets/app.js',
    '/pair',
    '/',
    '/api/cards',
  ])('refuses a WebSocket upgrade on %s', async (path) => {
    const { relay, board } = await boardBehindRelay({ webRoot: builtBoard() });
    expect(refusedStatuses).toContain(await refusalStatus(socketUrl(relay, path)));
    const separator = path.includes('?') ? '&' : '?';
    expect(refusedStatuses).toContain(
      await refusalStatus(socketUrl(relay, `${path}${separator}token=${board.token}`)),
    );
  });
});

describe('managing remote access only from the board machine', () => {
  it('refuses the local-only routes through the tunnel even to a paired device', async () => {
    const paired = await boardBehindRelay();
    const token = await pairDevice(paired);
    const refusals = await Promise.all([
      remoteFetch(paired.relay, '/api/remote', token, {
        method: 'POST',
        body: JSON.stringify({ enabled: false }),
      }),
      remoteFetch(paired.relay, '/api/remote/pairing', token, { method: 'POST', body: '{}' }),
      remoteFetch(paired.relay, '/api/remote/devices', token),
      remoteFetch(paired.relay, '/api/remote/devices/1', token, { method: 'DELETE' }),
      remoteFetch(paired.relay, '/api/remote/devices/1/link', token, {
        method: 'POST',
        body: '{}',
      }),
    ]);
    for (const refusal of refusals) {
      expect(refusal.status).toBe(403);
      expect(await refusal.json()).toEqual({ error: "Only on the board's own machine" });
    }
    expect((await paired.board.api('GET', '/api/remote/devices')).body).toHaveLength(1);
  });

  it('refuses every own-server route through the tunnel even to a paired device', async () => {
    const paired = await boardBehindRelay();
    const token = await pairDevice(paired);
    const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
    const refusals = await Promise.all([
      remoteFetch(paired.relay, '/api/remote/server', token),
      remoteFetch(paired.relay, '/api/remote/server', token, {
        method: 'PUT',
        body: JSON.stringify({ host: '203.0.113.10', domain: 'relay.example.com' }),
      }),
      remoteFetch(paired.relay, '/api/remote/server/keys', token),
      remoteFetch(paired.relay, '/api/remote/server/host-key', token, post({})),
      remoteFetch(
        paired.relay,
        '/api/remote/server/host-key/confirm',
        token,
        post({ fingerprint: 'SHA256:x' }),
      ),
      remoteFetch(paired.relay, '/api/remote/server/check', token, post({})),
      remoteFetch(paired.relay, '/api/remote/server/deploy', token, post({})),
      remoteFetch(paired.relay, '/api/remote/server/remove', token, post({})),
      remoteFetch(paired.relay, '/api/remote/server/job', token),
      remoteFetch(paired.relay, '/api/remote/server/job/cancel', token, post({})),
    ]);
    for (const refusal of refusals) {
      expect(refusal.status).toBe(403);
      expect(await refusal.json()).toEqual({ error: "Only on the board's own machine" });
    }
    expect((await paired.board.api('GET', '/api/remote/server')).body).toMatchObject({
      settings: null,
    });
  });

  it('answers revoking an unknown device with not found', async () => {
    const board = await startTestServer();
    expect(await board.api('DELETE', '/api/remote/devices/42')).toMatchObject({ status: 404 });
  });
});

describe('managing the Telegram account only from the board machine', () => {
  it('refuses the switch, signing in, the code, the password, cancelling and disconnecting through the tunnel', async () => {
    const paired = await boardBehindRelay();
    const token = await pairDevice(paired);
    const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
    const refusals = await Promise.all([
      remoteFetch(
        paired.relay,
        '/api/telegram/sign-in',
        token,
        post({ apiId: 1, apiHash: 'hash', phone: '+10000000000' }),
      ),
      remoteFetch(paired.relay, '/api/telegram/code', token, post({ code: '12345' })),
      remoteFetch(paired.relay, '/api/telegram/password', token, post({ password: 'secret' })),
      remoteFetch(paired.relay, '/api/telegram/cancel', token, post({})),
      remoteFetch(paired.relay, '/api/telegram', token, { method: 'DELETE' }),
      remoteFetch(paired.relay, '/api/telegram', token, post({ enabled: false })),
    ]);
    for (const refusal of refusals) {
      expect(refusal.status).toBe(403);
      expect(await refusal.json()).toEqual({ error: "Only on the board's own machine" });
    }
  });

  it('still shows a paired device the Telegram status and the reply instructions', async () => {
    const paired = await boardBehindRelay();
    const token = await pairDevice(paired);
    const status = await remoteFetch(paired.relay, '/api/telegram', token);
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ state: 'signed-out' });
    const instructions = await remoteFetch(paired.relay, '/api/telegram/instructions', token);
    expect(instructions.status).toBe(200);
  });
});

describe('the Telegram account seen through the tunnel', () => {
  it('shows a paired device the account without its phone number and tells it is remote', async () => {
    const paired = await boardBehindRelay({ telegramConnector: fakeTelegram().connect });
    await paired.board.api('POST', '/api/telegram/sign-in', {
      apiId: 12345,
      apiHash: 'abc123hash',
      phone: '+15550001111',
    });
    await paired.board.api('POST', '/api/telegram/code', { code: '24680' });
    const token = await pairDevice(paired);
    const remote = await remoteFetch(paired.relay, '/api/telegram', token);
    expect(await remote.json()).toMatchObject({
      state: 'signed-in',
      account: { userId: '777000123', username: 'ada', phone: null },
      viewer: 'remote',
    });
    expect((await paired.board.api('GET', '/api/telegram')).body).toMatchObject({
      account: { phone: '15550001111' },
      viewer: 'local',
    });
  });
});

describe('revoking a device', () => {
  it('refuses its token from then on and closes its open sockets at once', async () => {
    const paired = await boardBehindRelay();
    const token = await pairDevice(paired);
    const other = await pairDevice(paired, 'Tablet');
    const feed = await openSocket(socketUrl(paired.relay, `/events?token=${token}`));
    const otherFeed = await openSocket(socketUrl(paired.relay, `/events?token=${other}`));
    const closed = new Promise<void>((resolve) => {
      feed.once('close', () => {
        resolve();
      });
    });
    const devices = (await paired.board.api('GET', '/api/remote/devices')).body as Device[];
    const revoked = devices.find((device) => device.name === 'iPhone Safari');
    expect(
      await paired.board.api('DELETE', `/api/remote/devices/${String(revoked?.id ?? 0)}`),
    ).toMatchObject({ status: 200 });
    await closed;
    const refused = await remoteFetch(paired.relay, '/api/cards', token);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({
      error: 'This device is not paired with the board any more',
      reason: 'device-not-paired',
    });
    expect(await refusalStatus(socketUrl(paired.relay, `/events?token=${token}`))).toBe(401);
    await vi.waitFor(() => {
      expect(otherFeed.readyState).toBe(WebSocket.OPEN);
    });
    expect((await remoteFetch(paired.relay, '/api/cards', other)).status).toBe(200);
  });

  it.skipIf(!tmuxAvailable())('closes its open terminal at once', async () => {
    const { tmux, env } = privateTmux({ TABLINE_CLAUDE: fakeClaude('exec cat') });
    const paired = await boardBehindRelay({ env });
    const target = launchSession(
      tmux,
      {
        cwd: tempFolder('tabline-terminal-'),
        cardId: null,
        resume: null,
        claudeArgs: [],
        keepExitedPane: false,
      },
      env,
    );
    const token = await pairDevice(paired);
    const terminal = await openSocket(
      socketUrl(paired.relay, `/term?target=${target}&token=${token}`),
    );
    const closed = new Promise<void>((resolve) => {
      terminal.once('close', () => {
        resolve();
      });
    });
    const [device] = (await paired.board.api('GET', '/api/remote/devices')).body as Device[];
    await paired.board.api('DELETE', `/api/remote/devices/${String(device?.id ?? 0)}`);
    await closed;
    expect(
      await refusalStatus(socketUrl(paired.relay, `/term?target=${target}&token=${token}`)),
    ).toBe(401);
  });
});
