import net from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import {
  createCard,
  databasePath,
  ensureProject,
  openDatabase,
  recordSession,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createChangeFeed } from '../src/change-feed.ts';
import { startTestServer, tempHome } from './harness.ts';
import { waitFor } from './tmux-harness.ts';

const handshakeKey = 'dGhlIHNhbXBsZSBub25jZQ==';

function upgradeRequest(port: number, path: string): string {
  return `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${String(port)}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${handshakeKey}\r\nSec-WebSocket-Version: 13\r\n\r\n`;
}

function portOf(url: string): number {
  return Number(new URL(url).port);
}

function openRaw(port: number, onData: (socket: net.Socket) => void): Promise<net.Socket> {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1', () => {
      resolve(socket);
    });
    socket.on('error', () => undefined);
    socket.once('data', () => {
      onData(socket);
    });
  });
}

function closed(socket: net.Socket): Promise<void> {
  return new Promise((resolve) => {
    socket.once('close', () => {
      resolve();
    });
  });
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function eventsUrl(url: string, token: string): string {
  return `${url.replace(/^http/, 'ws')}/events?token=${token}`;
}

function connect(url: string, headers: Record<string, string> = {}): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { headers });
    socket.once('open', () => {
      resolve(socket);
    });
    socket.once('error', reject);
  });
}

function nextMessage(socket: WebSocket): Promise<string> {
  return new Promise((resolve) => {
    socket.once('message', (data: Buffer) => {
      resolve(data.toString('utf8'));
    });
  });
}

function failingPrepare(db: DatabaseSync, failures: (call: number) => boolean) {
  const state = { calls: 0 };
  const proxy = new Proxy(db, {
    get(target, key) {
      if (key === 'prepare') {
        return (sql: string) => {
          state.calls += 1;
          if (failures(state.calls)) throw new Error('database is busy');
          return target.prepare(sql);
        };
      }
      const value: unknown = Reflect.get(target, key);
      return typeof value === 'function' ? (value.bind(target) as unknown) : value;
    },
  });
  return { proxy, state };
}

describe('a change feed whose database fails', () => {
  it('reports each failure and stops polling after five in a row', async () => {
    const db = openDatabase(databasePath(tempHome()));
    const failures: unknown[] = [];
    const feed = createChangeFeed(db, 10, (error) => {
      failures.push(error);
    });
    db.close();
    await waitFor(() => failures.length >= 5);
    await pause(100);
    feed.stop();
    expect(failures).toHaveLength(5);
  });

  it('keeps polling after a transient failure', async () => {
    const db = openDatabase(databasePath(tempHome()));
    const failures: unknown[] = [];
    const { proxy, state } = failingPrepare(db, (call) => call > 1 && call <= 4);
    const feed = createChangeFeed(proxy, 10, (error) => {
      failures.push(error);
    });
    await waitFor(() => failures.length === 3 && state.calls > 8);
    feed.stop();
    expect(failures).toHaveLength(3);
  });

  it('does not count failures that are not consecutive towards stopping', async () => {
    const db = openDatabase(databasePath(tempHome()));
    const failures: unknown[] = [];
    const { proxy, state } = failingPrepare(db, (call) => call > 1 && call % 2 === 0);
    const feed = createChangeFeed(proxy, 10, (error) => {
      failures.push(error);
    });
    await waitFor(() => failures.length > 5 && state.calls > 12);
    feed.stop();
  });
});

describe('the change feed', () => {
  it('tells the board about a write made by another process', async () => {
    const { url, token, seed } = await startTestServer();
    const socket = await connect(eventsUrl(url, token));
    const message = nextMessage(socket);
    const project = ensureProject(seed, '/work/app');
    createCard(seed, { projectId: project.id, title: 'From a session', createdBy: 'agent' });
    expect(await message).toBe('changed');
    socket.close();
  });

  it('tells the board about a write made through the API', async () => {
    const { url, token, api } = await startTestServer();
    const socket = await connect(eventsUrl(url, token));
    const message = nextMessage(socket);
    await api('POST', '/api/projects', { path: '/work/app' });
    expect(await message).toBe('changed');
    socket.close();
  });

  it('tells the board when a card is made for a session', async () => {
    const { url, token, api, seed } = await startTestServer();
    const socket = await connect(eventsUrl(url, token));
    const seeded = nextMessage(socket);
    const project = ensureProject(seed, '/work/app');
    const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
    recordSession(seed, {
      id: sessionId,
      projectId: project.id,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
    expect(await seeded).toBe('changed');
    const message = nextMessage(socket);
    await api('POST', `/api/sessions/${sessionId}/card`, {});
    expect(await message).toBe('changed');
    socket.close();
  });

  it('refuses a connection without the token', async () => {
    const { url } = await startTestServer();
    await expect(connect(`${url.replace(/^http/, 'ws')}/events`)).rejects.toThrow(/401/);
  });

  it('refuses a connection from another origin', async () => {
    const { url, token } = await startTestServer();
    await expect(
      connect(eventsUrl(url, token), { origin: 'https://evil.example' }),
    ).rejects.toThrow(/403/);
  });

  it('accepts the bearer header on the events connection', async () => {
    const { url, token } = await startTestServer();
    const socket = await connect(`${url.replace(/^http/, 'ws')}/events`, {
      authorization: `Bearer ${token}`,
    });
    socket.close();
  });

  it('refuses a cookie carrying the token on the events connection', async () => {
    const { url, token } = await startTestServer();
    await expect(
      connect(`${url.replace(/^http/, 'ws')}/events`, { cookie: `tracker_token=${token}` }),
    ).rejects.toThrow(/401/);
  });

  it('refuses a connection addressed to another host name', async () => {
    const { url, token } = await startTestServer();
    await expect(connect(eventsUrl(url, token), { host: 'evil.example' })).rejects.toThrow(/403/);
  });

  it('tells the client why it was refused', async () => {
    const { url } = await startTestServer();
    const raw = await openRaw(portOf(url), () => undefined);
    let received = '';
    raw.on('data', (chunk: Buffer) => {
      received += chunk.toString('utf8');
    });
    raw.write(upgradeRequest(portOf(url), '/events'));
    await closed(raw);
    expect(received).toMatch(/^HTTP\/1\.1 401 Unauthorized/);
  });

  it('refuses an upgrade on any other path', async () => {
    const { url, token } = await startTestServer();
    await expect(connect(`${url.replace(/^http/, 'ws')}/other?token=${token}`)).rejects.toThrow(
      /404/,
    );
  });

  it('survives a client resetting the socket during a rejected upgrade', async () => {
    const { url, api } = await startTestServer();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const socket = net.connect(portOf(url), '127.0.0.1', () => {
        socket.write(upgradeRequest(portOf(url), '/events'));
        socket.resetAndDestroy();
      });
      socket.on('error', () => undefined);
      await closed(socket);
    }
    await pause(100);
    expect((await api('GET', '/api/projects')).status).toBe(200);
  });

  it('survives a malformed frame from a client that holds the token', async () => {
    const { url, token, seed, api } = await startTestServer();
    const raw = await openRaw(portOf(url), (socket) => {
      socket.write(Buffer.from([0xf1, 0x80, 0, 0, 0, 0]));
    });
    raw.write(upgradeRequest(portOf(url), `/events?token=${token}`));
    await closed(raw);
    const healthy = await connect(eventsUrl(url, token));
    const message = nextMessage(healthy);
    createCard(seed, {
      projectId: ensureProject(seed, '/work/app').id,
      title: 'After the bad frame',
      createdBy: 'agent',
    });
    expect(await message).toBe('changed');
    expect((await api('GET', '/api/projects')).status).toBe(200);
    healthy.close();
  });

  it('closes a client that sends a message', async () => {
    const { url, token } = await startTestServer();
    const socket = await connect(eventsUrl(url, token));
    const closing = new Promise<number>((resolve) => {
      socket.once('close', (code: number) => {
        resolve(code);
      });
    });
    socket.send('hello');
    expect(await closing).toBe(1008);
  });
});
