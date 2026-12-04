import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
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
} from './fake-agent.ts';

const secret = 'enroll-secret-for-tests';
const publicHost = 'relay.test';

function stateFolder(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'trk-relay-')));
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

describe('enrollment', () => {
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
    expect(refused).toMatchObject({ kind: 'closed', code: 4003 });
    await readyAgent(relay, second);
  });
});

describe('the board tunnel', () => {
  it('refuses a tunnel whose signature does not match the enrolled key', async () => {
    const relay = await startTestRelay();
    await enroll(relay, generateBoardKeys());
    const outcome = await connectFakeAgent(relay.url, generateBoardKeys().privateKey);
    expect(outcome).toMatchObject({ kind: 'closed', code: 4003 });
  });

  it('refuses a tunnel when no board is enrolled', async () => {
    const relay = await startTestRelay();
    const outcome = await connectFakeAgent(relay.url, generateBoardKeys().privateKey);
    expect(outcome).toEqual({ kind: 'refused', status: 403 });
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
