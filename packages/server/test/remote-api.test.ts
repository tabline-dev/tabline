import { generateKeyPairSync } from 'node:crypto';
import { forgetRemoteConfig, readRemoteConfig } from '@tracker/core';
import { describe, expect, it, vi } from 'vitest';
import { startTestServer, tempHome } from './harness.ts';
import { configureRemote, enrolledRelay, tunnelOf } from './relay-harness.ts';

describe('remote access settings of the board', () => {
  it('reports remote access as not set up when there is no remote.json', async () => {
    const board = await startTestServer();
    expect(await board.api('GET', '/api/remote')).toEqual({
      status: 200,
      body: {
        configured: false,
        enabled: false,
        relayUrl: null,
        tunnel: 'off',
        lastError: null,
        viewer: 'local',
      },
    });
  });

  it('opens the tunnel at start when remote access is enabled, and refuses remote requests without a paired device', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const home = tempHome();
    configureRemote(home, relay.url, privateKey);
    const board = await startTestServer({ home });
    await tunnelOf(board, 'connected');
    expect((await board.api('GET', '/api/remote')).body).toEqual({
      configured: true,
      enabled: true,
      relayUrl: relay.url,
      tunnel: 'connected',
      lastError: null,
      viewer: 'local',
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
    configureRemote(home, relay.url, privateKey);
    const board = await startTestServer({ home, admitsRemote: () => true });
    await tunnelOf(board, 'connected');
    expect((await fetch(`${relay.url}/api/projects`)).status).toBe(401);
    expect((await fetch(`${relay.url}/api/projects?token=${board.token}`)).status).toBe(403);
    expect(await board.api('GET', '/api/projects')).toMatchObject({ status: 200 });
  });

  it('turns the tunnel off and on and remembers the choice', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const home = tempHome();
    configureRemote(home, relay.url, privateKey);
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
    configureRemote(board.home, relay.url, privateKey);
    await tunnelOf(board, 'connected');
  });

  it('closes the tunnel on its own soon after remote access is forgotten', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const home = tempHome();
    configureRemote(home, relay.url, privateKey);
    await startTestServer({ home, remoteCheckMs: 20 });
    await vi.waitFor(async () => {
      expect((await fetch(`${relay.url}/api/cards`)).status).toBe(403);
    });
    forgetRemoteConfig(home);
    await vi.waitFor(async () => {
      expect((await fetch(`${relay.url}/`)).status).toBe(503);
    });
  });

  it('reports why the tunnel keeps failing', async () => {
    const home = tempHome();
    const { privateKey } = generateKeyPairSync('ed25519');
    configureRemote(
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
      body: { error: expect.stringMatching(/tabline remote connect/) as unknown },
    });
  });

  it('refuses a switch that is not true or false', async () => {
    const board = await startTestServer();
    expect(await board.api('POST', '/api/remote', { enabled: 'yes' })).toMatchObject({
      status: 400,
    });
  });

  it('connects to a running relay by its address and secret and opens the tunnel', async () => {
    const { relay, secret } = await enrolledRelay();
    const board = await startTestServer();
    expect(
      await board.api('POST', '/api/remote/connect', { relayUrl: `${relay.url}/`, secret }),
    ).toMatchObject({
      status: 200,
      body: { configured: true, enabled: true, relayUrl: relay.url },
    });
    await tunnelOf(board, 'connected');
  });

  it('keeps the current relay when another one refuses the secret', async () => {
    const { relay, privateKey } = await enrolledRelay();
    const home = tempHome();
    configureRemote(home, relay.url, privateKey);
    const before = readRemoteConfig(home);
    const board = await startTestServer({ home });
    expect(
      await board.api('POST', '/api/remote/connect', { relayUrl: relay.url, secret: 'wrong' }),
    ).toMatchObject({ status: 409, body: { error: 'The relay refused the enrollment secret' } });
    expect(readRemoteConfig(home)).toEqual(before);
  });

  it.each([
    [{ secret: 'x' }, 400, 'Enter the relay address'],
    [{ relayUrl: 'relay.example', secret: ' ' }, 400, 'Enter the enrollment secret'],
    [{ relayUrl: 'http://relay.example', secret: 'x' }, 409, /must start with https/],
  ])('refuses to connect with %o', async (body, status, error) => {
    const board = await startTestServer();
    const answer = await board.api('POST', '/api/remote/connect', body);
    expect(answer.status).toBe(status);
    expect((answer.body as { error: string }).error).toMatch(error);
    expect(readRemoteConfig(board.home)).toBeNull();
  });
});
