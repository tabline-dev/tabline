import type { IncomingMessage } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';

export interface ChangeFeed {
  readonly announce: () => void;
  readonly subscribe: (listener: () => void) => void;
  readonly accept: (request: IncomingMessage, socket: Duplex, head: Buffer) => void;
  readonly stop: () => void;
}

const maxConsecutiveFailures = 5;

export function createChangeFeed(
  db: DatabaseSync,
  pollMs: number,
  logFailure: (error: unknown) => void,
): ChangeFeed {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const listeners: (() => void)[] = [];
  const announce = () => {
    for (const client of sockets.clients) {
      if (client.readyState === WebSocket.OPEN) client.send('changed');
    }
    for (const listener of listeners) listener();
  };
  let seenVersion = dataVersion(db);
  let consecutiveFailures = 0;
  const timer = setInterval(() => {
    let version: number;
    try {
      version = dataVersion(db);
      consecutiveFailures = 0;
    } catch (error) {
      logFailure(error);
      consecutiveFailures += 1;
      if (consecutiveFailures >= maxConsecutiveFailures) clearInterval(timer);
      return;
    }
    if (version !== seenVersion) {
      seenVersion = version;
      announce();
    }
  }, pollMs);
  timer.unref();
  return {
    announce,
    subscribe: (listener) => {
      listeners.push(listener);
    },
    accept: (request, socket, head) => {
      sockets.handleUpgrade(request, socket, head, (client) => {
        client.on('error', () => {
          client.terminate();
        });
        client.on('message', () => {
          client.close(1008);
        });
        sockets.emit('connection', client, request);
      });
    },
    stop: () => {
      clearInterval(timer);
      for (const client of sockets.clients) client.terminate();
      sockets.close();
    },
  };
}

function dataVersion(db: DatabaseSync): number {
  const value = db.prepare('PRAGMA data_version').get()?.['data_version'];
  return typeof value === 'number' ? value : Number(value);
}

export function rejectUpgrade(socket: Duplex, status: 400 | 401 | 403 | 404 | 500 | 503): void {
  const reason = {
    400: 'Bad Request',
    401: 'Unauthorized',
    403: 'Forbidden',
    404: 'Not Found',
    500: 'Internal Server Error',
    503: 'Service Unavailable',
  }[status];
  const grace = setTimeout(() => {
    socket.destroy();
  }, 1000);
  grace.unref();
  socket.once('close', () => {
    clearTimeout(grace);
  });
  socket.end(`HTTP/1.1 ${String(status)} ${reason}\r\nConnection: close\r\n\r\n`, () => {
    socket.destroy();
  });
}
