import { currentToken } from './token.ts';

type Listener = () => void;

const listeners = new Set<Listener>();
const reconnectDelayMs = 1000;
let socket: WebSocket | null = null;

export function onChange(listener: Listener): () => void {
  listeners.add(listener);
  connect();
  return () => {
    listeners.delete(listener);
  };
}

function connect(): void {
  if (socket !== null) return;
  const url = new URL('/events', window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const token = currentToken();
  if (token !== '') url.searchParams.set('token', token);
  const opened = new WebSocket(url);
  socket = opened;
  opened.addEventListener('message', notifyAll);
  opened.addEventListener('close', () => {
    socket = null;
    setTimeout(() => {
      if (listeners.size === 0) return;
      connect();
      notifyAll();
    }, reconnectDelayMs);
  });
}

function notifyAll(): void {
  for (const listener of listeners) listener();
}
