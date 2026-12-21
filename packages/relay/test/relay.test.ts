import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { WebSocket } from 'ws';
import type { Frame } from '../src/protocol.ts';
import { type RelayLimits, type RunningRelay, startRelay } from '../src/relay.ts';
import {
  type BoardKeys,
  connectFakeAgent,
  type FakeAgent,
  generateBoardKeys,
  proveTo,
} from './fake-agent.ts';

const secret = 'enroll-secret-for-tests-0123456789abcdef';
const publicHost = 'relay.test';

function stateFolder(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'tabline-relay-')));
  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

async function startTestRelay(
  limits: Partial<RelayLimits> = {},
  stateDir = stateFolder(),
): Promise<RunningRelay> {
  const relay = await startRelay({
    host: '127.0.0.1',
    port: 0,
    stateDir,
    enrollSecret: secret,
    publicHost,
    limits,
  });
  onTestFinished(() => relay.close());
  return relay;
}

function enroll(relay: RunningRelay, keys: BoardKeys, given = secret): Promise<Response> {
  return fetch(`${relay.url}/_relay/enroll`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: given, publicKey: keys.publicKeyPem }),
  });
}

async function readyAgent(relay: RunningRelay, keys: BoardKeys): Promise<FakeAgent> {
  const outcome = await connectFakeAgent(relay.url, keys.privateKey);
  if (outcome.kind !== 'ready') throw new Error(`Agent was not admitted: ${outcome.kind}`);
  onTestFinished(() => {
    outcome.agent.socket.terminate();
  });
  return outcome.agent;
}

async function enrolledRelay(limits: Partial<RelayLimits> = {}) {
  const relay = await startTestRelay(limits);
  const keys = generateBoardKeys();
  await enroll(relay, keys);
  const agent = await readyAgent(relay, keys);
  return { relay, keys, agent };
}

const isOpen = (frame: Frame) => frame.kind === 'open';

function rawExchange(port: number, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    let reply = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      reply += chunk;
    });
    socket.on('end', () => {
      resolve(reply);
    });
    socket.on('error', reject);
    socket.write(request);
  });
}

describe('starting', () => {
  it('refuses an enrollment secret shorter than 32 characters', async () => {
    await expect(
      startRelay({
        host: '127.0.0.1',
        port: 0,
        stateDir: stateFolder(),
        enrollSecret: 'short',
        publicHost,
      }),
    ).rejects.toThrow(/at least 32 characters/);
  });

  it('refuses to start on a corrupt board list and names the file', async () => {
    const stateDir = stateFolder();
    writeFileSync(join(stateDir, 'boards.json'), '{ not json');
    await expect(startTestRelay({}, stateDir)).rejects.toThrow(/boards\.json/);
  });
});

describe('enrollment', () => {
  it('throttles enrollment attempts from one address', async () => {
    const relay = await startTestRelay({ enrollAttemptsPerAddress: 2 });
    const keys = generateBoardKeys();
    expect((await enroll(relay, keys)).status).toBe(200);
    expect((await enroll(relay, keys, 'wrong')).status).toBe(403);
    expect((await enroll(relay, keys, 'wrong')).status).toBe(403);
    expect((await enroll(relay, keys)).status).toBe(429);
  });

  it('throttles enrollment attempts from all addresses together', async () => {
    const relay = await startTestRelay({ enrollAttemptsTotal: 2 });
    const keys = generateBoardKeys();
    const from = (address: string) =>
      fetch(`${relay.url}/_relay/enroll`, {
        method: 'POST',
        headers: { 'x-real-ip': address },
        body: JSON.stringify({ secret: 'wrong', publicKey: keys.publicKeyPem }),
      });
    expect((await from('10.0.0.1')).status).toBe(403);
    expect((await from('10.0.0.2')).status).toBe(403);
    expect((await from('10.0.0.3')).status).toBe(429);
  });

  it('stores the board key under the public host name in a file only its owner reads', async () => {
    const stateDir = stateFolder();
    const relay = await startTestRelay({}, stateDir);
    const keys = generateBoardKeys();
    const response = await enroll(relay, keys);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ host: publicHost });
    const path = join(stateDir, 'boards.json');
    expect(statSync(path).mode & 0o777).toBe(0o600);
    const boards = JSON.parse(readFileSync(path, 'utf8')) as Record<string, { publicKey: string }>;
    expect(boards[publicHost]?.publicKey).toBe(keys.publicKeyPem);
  });

  it('refuses a wrong secret', async () => {
    const relay = await startTestRelay();
    const response = await enroll(relay, generateBoardKeys(), 'wrong');
    expect(response.status).toBe(403);
  });

  it('refuses a key that is not an Ed25519 public key', async () => {
    const relay = await startTestRelay();
    const response = await fetch(`${relay.url}/_relay/enroll`, {
      method: 'POST',
      body: JSON.stringify({ secret, publicKey: 'not a key' }),
    });
    expect(response.status).toBe(400);
  });

  it('replaces the board key when enrolled again and drops the old board tunnel', async () => {
    const relay = await startTestRelay();
    const first = generateBoardKeys();
    await enroll(relay, first);
    const agent = await readyAgent(relay, first);
    const second = generateBoardKeys();
    await enroll(relay, second);
    expect((await agent.closed).code).toBe(4001);
    const refused = await connectFakeAgent(relay.url, first.privateKey);
    expect(refused).toMatchObject({ kind: 'refused', status: 403 });
    await readyAgent(relay, second);
  });
});

describe('the board tunnel', () => {
  it('refuses a tunnel whose signature does not match the enrolled key', async () => {
    const relay = await startTestRelay();
    await enroll(relay, generateBoardKeys());
    const outcome = await connectFakeAgent(relay.url, generateBoardKeys().privateKey);
    expect(outcome).toEqual({
      kind: 'refused',
      status: 403,
      body: `Signature does not match the board key enrolled for ${publicHost}`,
    });
  });

  it('refuses a tunnel when no board is enrolled', async () => {
    const relay = await startTestRelay();
    const outcome = await connectFakeAgent(relay.url, generateBoardKeys().privateKey);
    expect(outcome).toMatchObject({ kind: 'refused', status: 403 });
  });

  it('refuses a proof signed for another host name', async () => {
    const relay = await startTestRelay();
    const keys = generateBoardKeys();
    await enroll(relay, keys);
    const outcome = await connectFakeAgent(relay.url, keys.privateKey, 'other.example');
    expect(outcome).toMatchObject({ kind: 'refused', status: 403 });
  });

  it('refuses a replayed proof and a nonce it never issued', async () => {
    const relay = await startTestRelay();
    const keys = generateBoardKeys();
    await enroll(relay, keys);
    const proof = await proveTo(relay.url, keys.privateKey, publicHost);
    const first = await connectFakeAgent(relay.url, keys.privateKey, publicHost, proof);
    expect(first.kind).toBe('ready');
    if (first.kind === 'ready') {
      onTestFinished(() => {
        first.agent.socket.terminate();
      });
    }
    expect(await connectFakeAgent(relay.url, keys.privateKey, publicHost, proof)).toMatchObject({
      kind: 'refused',
      status: 401,
    });
    expect(
      await connectFakeAgent(relay.url, keys.privateKey, publicHost, {
        nonce: 'made-up',
        signature: proof.signature,
      }),
    ).toMatchObject({ kind: 'refused', status: 401 });
  });

  it('refuses an expired challenge', async () => {
    const relay = await startTestRelay({ challengeMs: 1 });
    const keys = generateBoardKeys();
    await enroll(relay, keys);
    const proof = await proveTo(relay.url, keys.privateKey, publicHost);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await connectFakeAgent(relay.url, keys.privateKey, publicHost, proof)).toMatchObject({
      kind: 'refused',
      status: 401,
    });
  });

  it('still admits the board after a flood of challenge requests', async () => {
    const relay = await startTestRelay();
    const keys = generateBoardKeys();
    await enroll(relay, keys);
    const proof = await proveTo(relay.url, keys.privateKey, publicHost);
    await Promise.all(
      Array.from({ length: 300 }, () =>
        fetch(`${relay.url}/_relay/challenge`).then((r) => r.text()),
      ),
    );
    const outcome = await connectFakeAgent(relay.url, keys.privateKey, publicHost, proof);
    expect(outcome.kind).toBe('ready');
    if (outcome.kind === 'ready') {
      onTestFinished(() => {
        outcome.agent.socket.terminate();
      });
    }
  });

  it('keeps a nonce usable after a wrong signature on it', async () => {
    const relay = await startTestRelay();
    const keys = generateBoardKeys();
    await enroll(relay, keys);
    const proof = await proveTo(relay.url, keys.privateKey, publicHost);
    const forged = await proveTo(relay.url, generateBoardKeys().privateKey, publicHost);
    expect(
      await connectFakeAgent(relay.url, keys.privateKey, publicHost, {
        nonce: proof.nonce,
        signature: forged.signature,
      }),
    ).toMatchObject({ kind: 'refused', status: 403 });
    const outcome = await connectFakeAgent(relay.url, keys.privateKey, publicHost, proof);
    expect(outcome.kind).toBe('ready');
    if (outcome.kind === 'ready') {
      onTestFinished(() => {
        outcome.agent.socket.terminate();
      });
    }
  });

  it('answers its health check whether or not a board is connected', async () => {
    const relay = await startTestRelay();
    const health = await fetch(`${relay.url}/_relay/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ ok: true, version: null });
    const { relay: withBoard } = await enrolledRelay();
    expect((await fetch(`${withBoard.url}/_relay/health`)).status).toBe(200);
  });

  it('tells its version in the health check when it knows it', async () => {
    const relay = await startRelay({
      host: '127.0.0.1',
      port: 0,
      stateDir: stateFolder(),
      enrollSecret: secret,
      publicHost,
      version: '0.1.0+abc123',
    });
    onTestFinished(() => relay.close());
    const health = await fetch(`${relay.url}/_relay/health`);
    expect(await health.json()).toEqual({ ok: true, version: '0.1.0+abc123' });
  });

  it('confirms a board key it knows by a signed challenge, without opening a tunnel', async () => {
    const { relay, keys, agent } = await enrolledRelay();
    const verify = async (privateKey: BoardKeys['privateKey']) => {
      const proof = await proveTo(relay.url, privateKey, publicHost);
      return fetch(`${relay.url}/_relay/verify`, {
        headers: { 'x-relay-nonce': proof.nonce, 'x-relay-signature': proof.signature },
      });
    };
    expect((await verify(keys.privateKey)).status).toBe(204);
    expect((await verify(generateBoardKeys().privateKey)).status).toBe(403);
    expect((await fetch(`${relay.url}/_relay/verify`)).status).toBe(401);
    expect(agent.socket.readyState).toBe(WebSocket.OPEN);
    const empty = await startTestRelay();
    const proof = await proveTo(empty.url, keys.privateKey, publicHost);
    const unknown = await fetch(`${empty.url}/_relay/verify`, {
      headers: { 'x-relay-nonce': proof.nonce, 'x-relay-signature': proof.signature },
    });
    expect(unknown.status).toBe(403);
  });

  it('tells the host it serves along with the challenge', async () => {
    const relay = await startTestRelay();
    expect(await (await fetch(`${relay.url}/_relay/challenge`)).json()).toMatchObject({
      host: publicHost,
    });
  });

  it('resets only the stream of a malformed frame and keeps the tunnel', async () => {
    const { relay, agent } = await enrolledRelay();
    const answer = fetch(`${relay.url}/first`);
    const open = await agent.nextFrame(isOpen);
    agent.sendRaw(
      Buffer.concat([
        Buffer.from([0, 0, 0, open.streamId, 4]),
        Buffer.from(JSON.stringify({ status: 7, headers: [] })),
      ]),
    );
    expect((await answer).status).toBe(502);
    await agent.nextFrame((frame) => frame.kind === 'reset' && frame.streamId === open.streamId);
    expect(agent.socket.readyState).toBe(WebSocket.OPEN);
    const second = fetch(`${relay.url}/second`);
    const next = await agent.nextFrame(isOpen);
    agent.send({
      kind: 'response-head',
      streamId: next.streamId,
      head: { status: 204, headers: [] },
    });
    agent.send({ kind: 'end', streamId: next.streamId });
    expect((await second).status).toBe(204);
  });

  it('lets a newer tunnel replace the older one', async () => {
    const { relay, keys, agent } = await enrolledRelay();
    await readyAgent(relay, keys);
    expect((await agent.closed).code).toBe(4000);
  });
});

describe('browser traffic', () => {
  it('answers 503 with an offline page while no board is connected', async () => {
    const relay = await startTestRelay();
    const response = await fetch(`${relay.url}/`);
    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toMatch(/text\/html/);
    expect(await response.text()).toContain('The board is offline');
  });

  it('tells when the board was last seen once it has gone', async () => {
    const { relay, agent } = await enrolledRelay();
    agent.socket.close();
    await agent.closed;
    await new Promise((resolve) => setTimeout(resolve, 20));
    const page = await (await fetch(`${relay.url}/`)).text();
    expect(page).toMatch(/Last seen \d{4}-\d\d-\d\dT/);
  });

  it('refuses a browser request from another origin', async () => {
    const { relay } = await enrolledRelay();
    const response = await fetch(`${relay.url}/api/cards`, {
      headers: { origin: 'https://evil.example' },
    });
    expect(response.status).toBe(403);
  });

  it('forwards a request and streams the board answer back', async () => {
    const { relay, agent } = await enrolledRelay();
    const answer = fetch(`${relay.url}/api/cards?x=1`, {
      method: 'POST',
      headers: { origin: `https://${publicHost}`, 'content-type': 'text/plain' },
      body: 'hello',
    });
    const open = await agent.nextFrame(isOpen);
    expect(open).toMatchObject({
      kind: 'open',
      open: { method: 'POST', path: '/api/cards?x=1', isWebSocket: false },
    });
    const streamId = open.streamId;
    const data = await agent.nextFrame((frame) => frame.kind === 'data');
    expect(data).toEqual({ kind: 'data', streamId, chunk: Buffer.from('hello') });
    await agent.nextFrame((frame) => frame.kind === 'end');
    agent.send({
      kind: 'response-head',
      streamId,
      head: { status: 201, headers: [['x-board', 'yes']] },
    });
    agent.send({ kind: 'data', streamId, chunk: Buffer.from('made') });
    agent.send({ kind: 'end', streamId });
    const response = await answer;
    expect(response.status).toBe(201);
    expect(response.headers.get('x-board')).toBe('yes');
    expect(await response.text()).toBe('made');
  });

  it('refuses asterisk, absolute-form and unparsable targets without reaching the board', async () => {
    const { relay, agent } = await enrolledRelay();
    const { port } = new URL(relay.url);
    for (const target of ['*', 'http://evil.example/', '//[']) {
      const reply = await rawExchange(
        Number(port),
        `OPTIONS ${target} HTTP/1.1\r\nHost: ${publicHost}\r\nConnection: close\r\n\r\n`,
      );
      expect(reply).toMatch(/^HTTP\/1\.1 400/);
    }
    expect(agent.frames.filter(isOpen)).toEqual([]);
    expect(agent.socket.readyState).toBe(WebSocket.OPEN);
  });

  it('replaces forwarding headers from the browser with its own', async () => {
    const { relay, agent } = await enrolledRelay();
    void fetch(`${relay.url}/who`, {
      headers: { 'x-forwarded-for': '6.6.6.6', forwarded: 'for=6.6.6.6', 'x-real-ip': '7.7.7.7' },
    }).catch(() => undefined);
    const open = await agent.nextFrame(isOpen);
    if (open.kind !== 'open') throw new Error('expected an open frame');
    const named = (name: string) =>
      open.open.headers.filter(([header]) => header.toLowerCase() === name).map(([, v]) => v);
    expect(named('x-forwarded-for')).toEqual(['7.7.7.7']);
    expect(named('forwarded')).toEqual([]);
    expect(named('x-real-ip')).toEqual([]);
    expect(named('x-forwarded-proto')).toEqual(['https']);
    expect(named('x-forwarded-host')).toEqual([publicHost]);
  });

  it('resets the stream of a browser that does not read the answer', async () => {
    const { relay, agent } = await enrolledRelay({ streamBufferBytes: 64 * 1024 });
    const { port } = new URL(relay.url);
    const client = connect(Number(port), '127.0.0.1');
    onTestFinished(() => {
      client.destroy();
    });
    client.pause();
    client.write(`GET /big HTTP/1.1\r\nHost: ${publicHost}\r\n\r\n`);
    const open = await agent.nextFrame(isOpen);
    agent.send({
      kind: 'response-head',
      streamId: open.streamId,
      head: { status: 200, headers: [] },
    });
    const chunk = Buffer.alloc(256 * 1024);
    const seen = { reset: false };
    void agent
      .nextFrame((frame) => frame.kind === 'reset' && frame.streamId === open.streamId)
      .then(() => {
        seen.reset = true;
      });
    for (let sent = 0; sent < 400 && !seen.reset; sent += 1) {
      agent.send({ kind: 'data', streamId: open.streamId, chunk });
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    expect(seen.reset).toBe(true);
  });

  it('frees the slot of an answered stream whose browser stopped reading', async () => {
    const { relay, agent } = await enrolledRelay({
      streams: 1,
      flushMs: 100,
      streamBufferBytes: 256 * 1024 * 1024,
    });
    const { port } = new URL(relay.url);
    const client = connect(Number(port), '127.0.0.1');
    onTestFinished(() => {
      client.destroy();
    });
    client.pause();
    client.write(`GET /big HTTP/1.1\r\nHost: ${publicHost}\r\n\r\n`);
    const open = await agent.nextFrame(isOpen);
    agent.send({
      kind: 'response-head',
      streamId: open.streamId,
      head: { status: 200, headers: [] },
    });
    const chunk = Buffer.alloc(1024 * 1024);
    for (let sent = 0; sent < 48; sent += 1) {
      agent.send({ kind: 'data', streamId: open.streamId, chunk });
    }
    agent.send({ kind: 'end', streamId: open.streamId });
    await agent.nextFrame((frame) => frame.kind === 'reset' && frame.streamId === open.streamId);
    void fetch(`${relay.url}/next`).catch(() => undefined);
    expect(await agent.nextFrame(isOpen)).toMatchObject({ open: { path: '/next' } });
  });

  it('resets the WebSocket of a browser that does not read its messages', async () => {
    const { relay, agent } = await enrolledRelay({ streamBufferBytes: 64 * 1024 });
    const browser = new WebSocket(`${relay.url.replace('http', 'ws')}/term`);
    onTestFinished(() => {
      browser.terminate();
    });
    const open = await agent.nextFrame(isOpen);
    agent.send({
      kind: 'response-head',
      streamId: open.streamId,
      head: { status: 101, headers: [] },
    });
    await new Promise((resolve) => browser.once('open', resolve));
    browser.pause();
    const payload = Buffer.alloc(256 * 1024);
    const seen = { reset: false };
    void agent
      .nextFrame((frame) => frame.kind === 'reset' && frame.streamId === open.streamId)
      .then(() => {
        seen.reset = true;
      });
    for (let sent = 0; sent < 400 && !seen.reset; sent += 1) {
      agent.send({ kind: 'ws-message', streamId: open.streamId, isBinary: true, payload });
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    expect(seen.reset).toBe(true);
  });

  it('refuses a body over the limit without reaching the board', async () => {
    const { relay, agent } = await enrolledRelay({ bodyBytes: 10 });
    const response = await fetch(`${relay.url}/upload`, {
      method: 'POST',
      body: 'x'.repeat(11),
    });
    expect(response.status).toBe(413);
    expect(agent.frames.filter(isOpen)).toEqual([]);
  });

  it('cuts off a streamed body that grows over the limit', async () => {
    const { relay, agent } = await enrolledRelay({ bodyBytes: 10 });
    const status = await new Promise<number>((resolve, reject) => {
      const outgoing = httpRequest(`${relay.url}/upload`, { method: 'POST' }, (response) => {
        resolve(response.statusCode ?? 0);
        response.resume();
      });
      outgoing.on('error', reject);
      outgoing.write('x'.repeat(6));
      setTimeout(() => outgoing.end('x'.repeat(6)), 20);
    });
    expect(status).toBe(413);
    await agent.nextFrame((frame) => frame.kind === 'reset');
  });

  it('answers 503 when the tunnel already carries the most streams it may', async () => {
    const { relay, agent } = await enrolledRelay({ streams: 1 });
    void fetch(`${relay.url}/slow`).catch(() => undefined);
    await agent.nextFrame(isOpen);
    const response = await fetch(`${relay.url}/second`);
    expect(response.status).toBe(503);
  });

  it('gives up on a stream the board leaves idle', async () => {
    const { relay, agent } = await enrolledRelay({ idleMs: 50 });
    const response = await fetch(`${relay.url}/slow`);
    expect(response.status).toBe(504);
    await agent.nextFrame((frame) => frame.kind === 'reset');
  });

  it('answers 502 to requests in flight when the tunnel drops', async () => {
    const { relay, agent } = await enrolledRelay();
    const answer = fetch(`${relay.url}/slow`);
    await agent.nextFrame(isOpen);
    agent.socket.terminate();
    expect((await answer).status).toBe(502);
  });

  it('forwards a WebSocket once the board accepts it and relays messages both ways', async () => {
    const { relay, agent } = await enrolledRelay();
    const browser = new WebSocket(`${relay.url.replace('http', 'ws')}/events?token=t`);
    onTestFinished(() => {
      browser.terminate();
    });
    const open = await agent.nextFrame(isOpen);
    expect(open).toMatchObject({ open: { path: '/events?token=t', isWebSocket: true } });
    const streamId = open.streamId;
    agent.send({ kind: 'response-head', streamId, head: { status: 101, headers: [] } });
    await new Promise((resolve) => browser.once('open', resolve));
    browser.send('ping');
    expect(await agent.nextFrame((frame) => frame.kind === 'ws-message')).toEqual({
      kind: 'ws-message',
      streamId,
      isBinary: false,
      payload: Buffer.from('ping'),
    });
    const received = new Promise<string>((resolve) => {
      browser.once('message', (data: Buffer) => {
        resolve(data.toString());
      });
    });
    agent.send({ kind: 'ws-message', streamId, isBinary: false, payload: Buffer.from('changed') });
    expect(await received).toBe('changed');
    const closed = new Promise<number>((resolve) => browser.once('close', resolve));
    agent.send({ kind: 'close', streamId, code: 1008, reason: 'bye' });
    expect(await closed).toBe(1008);
  });

  it('passes on the board refusing a WebSocket', async () => {
    const { relay, agent } = await enrolledRelay();
    const browser = new WebSocket(`${relay.url.replace('http', 'ws')}/term`);
    const refused = new Promise<number>((resolve) => {
      browser.on('unexpected-response', (_request, response) => {
        resolve(response.statusCode ?? 0);
      });
    });
    browser.on('error', () => undefined);
    const open = await agent.nextFrame(isOpen);
    agent.send({
      kind: 'response-head',
      streamId: open.streamId,
      head: { status: 403, headers: [] },
    });
    agent.send({ kind: 'end', streamId: open.streamId });
    expect(await refused).toBe(403);
  });

  it('refuses a WebSocket from another origin and while the board is offline', async () => {
    const relay = await startTestRelay();
    const statusOf = (headers: Record<string, string>) =>
      new Promise<number>((resolve) => {
        const browser = new WebSocket(`${relay.url.replace('http', 'ws')}/events`, { headers });
        browser.on('unexpected-response', (_request, response) => {
          resolve(response.statusCode ?? 0);
        });
        browser.on('error', () => undefined);
      });
    expect(await statusOf({ origin: 'https://evil.example' })).toBe(403);
    expect(await statusOf({})).toBe(503);
  });
});
