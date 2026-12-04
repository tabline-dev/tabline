import { generateKeyPairSync } from 'node:crypto';
import { forgetRemoteConfig, readRemoteConfig, writeRemoteConfig } from '@tracker/core';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { type RunningRelay, startRelay } from '../../relay/src/relay.ts';
import { startTestServer, type TestServer, tempHome } from './harness.ts';
import { tempFolder } from './temp-folder.ts';

const secret = 'remote-api-secret-0123456789abcdefgh';

async function enrolledRelay(): Promise<{ relay: RunningRelay; privateKey: string }> {
  const relay = await startRelay({
    host: '127.0.0.1',
    port: 0,
    stateDir: tempFolder('trk-relay-state-'),
    enrollSecret: secret,
    publicHost: '127.0.0.1',
  });
  onTestFinished(() => relay.close());
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  await fetch(`${relay.url}/_relay/enroll`, {
    method: 'POST',
    body: JSON.stringify({ secret, publicKey: publicPem }),
  });
  return { relay, privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
}

function configure(home: string, relayUrl: string, privateKey: string, enabled = true): void {
  writeRemoteConfig(home, { relayUrl, privateKey, publicKey: 'unused', enabled });
}

async function tunnelOf(board: TestServer, expected: string): Promise<void> {
  await vi.waitFor(
    async () => {
      expect(await board.api('GET', '/api/remote')).toMatchObject({ body: { tunnel: expected } });
    },
    { timeout: 5000, interval: 20 },
  );
}

describe('remote access settings of the board', () => {
  it('reports remote access as not set up when there is no remote.json', async () => {
    const board = await startTestServer();
    expect(await board.api('GET', '/api/remote')).toEqual({
      status: 200,
      body: { configured: false, enabled: false, relayUrl: null, tunnel: 'off', lastError: null },
    });
  });

  it('opens the tunnel at start when remote access is enabled, and refuses remote requests without a paired device', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const home = tempHome();
    configure(home, relay.url, privateKey);
    const board = await startTestServer({ home });
    await tunnelOf(board, 'connected');
    expect((await board.api('GET', '/api/remote')).body).toEqual({
      configured: true,
      enabled: true,
      relayUrl: relay.url,
      tunnel: 'connected',
      lastError: null,
    });
    const remote = await fetch(`${relay.url}/api/projects`, {
      headers: { authorization: `Bearer ${board.token}` },
    });
    expect(remote.status).toBe(403);
    expect(await remote.json()).toEqual({ error: 'Remote access needs a paired device' });
  });

  it('answers a tunnelled API request as unauthorized even when the device check admits it', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const home = tempHome();
    configure(home, relay.url, privateKey);
    const board = await startTestServer({ home, admitsRemote: () => true });
    await tunnelOf(board, 'connected');
    expect((await fetch(`${relay.url}/api/projects`)).status).toBe(401);
    expect((await fetch(`${relay.url}/api/projects?token=${board.token}`)).status).toBe(403);
    expect(await board.api('GET', '/api/projects')).toMatchObject({ status: 200 });
  });

  it('turns the tunnel off and on and remembers the choice', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const home = tempHome();
    configure(home, relay.url, privateKey);
    const board = await startTestServer({ home });
    await tunnelOf(board, 'connected');
    expect(await board.api('POST', '/api/remote', { enabled: false })).toMatchObject({
      status: 200,
      body: { enabled: false, tunnel: 'off' },
    });
    expect(readRemoteConfig(home)?.enabled).toBe(false);
    await vi.waitFor(async () => {
      expect((await fetch(`${relay.url}/`)).status).toBe(503);
    });
    await board.api('POST', '/api/remote', { enabled: true });
    expect(readRemoteConfig(home)?.enabled).toBe(true);
    await tunnelOf(board, 'connected');
  });

  it('picks up remote access set up while the board runs', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const board = await startTestServer();
    configure(board.home, relay.url, privateKey);
    await tunnelOf(board, 'connected');
  });

  it('closes the tunnel on its own soon after remote access is forgotten', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const home = tempHome();
    configure(home, relay.url, privateKey);
    await startTestServer({ home, remoteCheckMs: 20 });
    await vi.waitFor(async () => {
      expect((await fetch(`${relay.url}/`)).status).toBe(403);
    });
    forgetRemoteConfig(home);
    await vi.waitFor(async () => {
      expect((await fetch(`${relay.url}/`)).status).toBe(503);
    });
  });

  it('reports why the tunnel keeps failing', async () => {
    const home = tempHome();
    const { privateKey } = generateKeyPairSync('ed25519');
    configure(
      home,
      'http://127.0.0.1:9',
      privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    );
    const board = await startTestServer({ home });
    await tunnelOf(board, 'reconnecting');
    const { body } = await board.api('GET', '/api/remote');
    expect(body).toMatchObject({ lastError: expect.stringMatching(/relay/i) as unknown });
  });

  it('refuses to switch remote access on before it is set up', async () => {
    const board = await startTestServer();
    expect(await board.api('POST', '/api/remote', { enabled: true })).toMatchObject({
      status: 409,
      body: { error: expect.stringMatching(/trk remote connect/) as unknown },
    });
  });

  it('refuses a switch that is not true or false', async () => {
    const board = await startTestServer();
    expect(await board.api('POST', '/api/remote', { enabled: 'yes' })).toMatchObject({
      status: 400,
    });
  });
});
