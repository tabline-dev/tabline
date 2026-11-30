import { listProjects } from './client.ts';
import { currentToken } from './token.ts';

type Listener = () => void;

const listeners = new Set<Listener>();
const baseDelayMs = 1000;
const maxDelayMs = 30_000;
const failuresBeforeProbe = 3;
let socket: WebSocket | null = null;
let failedAttempts = 0;
let failingToken: string | null = null;
let probedToken: string | null = null;
let probingToken: string | null = null;

export function onChange(listener: Listener): () => void {
  listeners.add(listener);
  connect();
  return () => {
    listeners.delete(listener);
  };
}

function connect(): void {
  if (socket !== null) return;
  const token = currentToken();
  if (token !== failingToken) {
    failingToken = token;
    failedAttempts = 0;
  }
  const url = new URL('/events', window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  if (token !== '') url.searchParams.set('token', token);
  const connection = new WebSocket(url);
  socket = connection;
  let wasOpen = false;
  connection.addEventListener('open', () => {
    wasOpen = true;
    failedAttempts = 0;
    probedToken = null;
  });
  connection.addEventListener('message', notifyAll);
  connection.addEventListener('close', () => {
    socket = null;
    if (!wasOpen) {
      failedAttempts += 1;
      if (failedAttempts >= failuresBeforeProbe) probeOnce(token);
    }
    setTimeout(reconnect, reconnectDelayMs());
  });
}

function reconnect(): void {
  if (listeners.size === 0 || currentToken() === '') return;
  connect();
  notifyAll();
}

function reconnectDelayMs(): number {
  if (failedAttempts === 0) return baseDelayMs;
  return Math.min(baseDelayMs * 2 ** (failedAttempts - 1), maxDelayMs);
}

function probeOnce(token: string): void {
  if (probedToken === token || probingToken === token) return;
  probingToken = token;
  listProjects().then(
    () => {
      probingToken = null;
      probedToken = token;
    },
    () => {
      probingToken = null;
    },
  );
}

function notifyAll(): void {
  for (const listener of listeners) listener();
}
