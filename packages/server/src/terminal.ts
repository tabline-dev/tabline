import type { IncomingMessage } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { Duplex } from 'node:stream';
import { getSession, SessionNotFound } from '@tracker/core';
import { type IPty, spawn } from 'node-pty';
import { WebSocket, WebSocketServer } from 'ws';
import {
  attachArgs,
  createTmux,
  hideStatusLine,
  isTmuxTarget,
  liveTargetsAsync,
  type Tmux,
  tmuxAt,
  withoutTmux,
} from './tmux.ts';

export interface Terminals {
  readonly accept: (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) => Promise<'accepted' | 400 | 404 | 503>;
  readonly stop: () => void;
}

interface ErrorSource {
  readonly on: (event: 'error', listener: (error: unknown) => void) => void;
}

interface Attachment {
  readonly tmux: Tmux;
  readonly target: string;
  readonly cols: number;
  readonly rows: number;
}

const defaultSize = { cols: 80, rows: 24 };
const colsRange = { min: 2, max: 500 };
const rowsRange = { min: 2, max: 200 };
const maxPasteBytes = 64 * 1024;
const pauseAboveBytes = 1024 * 1024;
const resumeBelowBytes = 256 * 1024;
const inputBytesPerSecond = 1024 * 1024;
export const defaultMaxTerminals = 16;
const boardTargetPattern = /^trk-[0-9a-f]{8}$/;

export function createTerminals(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  logFailure: (error: unknown) => void,
  maxTerminals: number = defaultMaxTerminals,
): Terminals {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: maxPasteBytes });
  return {
    accept: async (request, socket, head) => {
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      const size = sizeOf(query);
      if (size === null) return 400;
      const found = await findAttachment(db, env, query);
      if (found === null) return 404;
      if (sockets.clients.size >= maxTerminals) return 503;
      const attachment = { ...found, ...size };
      sockets.handleUpgrade(request, socket, head, (client) => {
        client.on('error', () => {
          client.terminate();
        });
        attach(client, attachment, env, logFailure);
      });
      return 'accepted';
    },
    stop: () => {
      for (const client of sockets.clients) client.terminate();
      sockets.close();
    },
  };
}

function sizeOf(query: URLSearchParams): { cols: number; rows: number } | null {
  const cols = numberParameter(query, 'cols', defaultSize.cols, colsRange);
  const rows = numberParameter(query, 'rows', defaultSize.rows, rowsRange);
  return cols === null || rows === null ? null : { cols, rows };
}

function numberParameter(
  query: URLSearchParams,
  name: string,
  fallback: number,
  range: { min: number; max: number },
): number | null {
  const raw = query.get(name);
  if (raw === null) return fallback;
  return /^[0-9]{1,4}$/.test(raw) && inRange(Number(raw), range) ? Number(raw) : null;
}

function inRange(value: number, range: { min: number; max: number }): boolean {
  return Number.isInteger(value) && value >= range.min && value <= range.max;
}

async function findAttachment(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  query: URLSearchParams,
): Promise<Pick<Attachment, 'tmux' | 'target'> | null> {
  const sessionId = query.get('session');
  if (sessionId !== null) return await findSessionAttachment(db, env, sessionId);
  const target = query.get('target');
  if (target === null || !boardTargetPattern.test(target)) return null;
  return await liveAttachment(createTmux(env), target, null);
}

async function findSessionAttachment(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  sessionId: string,
): Promise<Pick<Attachment, 'tmux' | 'target'> | null> {
  let session: ReturnType<typeof getSession>;
  try {
    session = getSession(db, sessionId);
  } catch (error) {
    if (error instanceof SessionNotFound) return null;
    throw error;
  }
  if (session.state === 'ended' || session.tmuxTarget === null || session.tmuxSocket === null) {
    return null;
  }
  return await liveAttachment(
    tmuxAt(env, session.tmuxSocket),
    session.tmuxTarget,
    session.tmuxServerPid,
  );
}

async function liveAttachment(
  tmux: Tmux,
  target: string,
  recordedServerPid: number | null,
): Promise<Pick<Attachment, 'tmux' | 'target'> | null> {
  if (!isTmuxTarget(target)) return null;
  const live = await liveTargetsAsync(tmux);
  if (live === null || !live.targets.has(target)) return null;
  if (recordedServerPid !== null && recordedServerPid !== live.pid) return null;
  await hideStatusLine(tmux, target).catch(() => undefined);
  return { tmux, target };
}

function attach(
  client: WebSocket,
  attachment: Attachment,
  env: NodeJS.ProcessEnv,
  logFailure: (error: unknown) => void,
): void {
  const fail = (error: unknown) => {
    logFailure(error);
    client.close(1011);
  };
  let terminal: IPty;
  try {
    terminal = spawn('tmux', attachArgs(attachment.tmux, attachment.target), {
      name: 'xterm-256color',
      cols: attachment.cols,
      rows: attachment.rows,
      env: withoutTmux(env),
    });
  } catch (error) {
    fail(error);
    return;
  }
  let exited = false;
  let paused = false;
  const resumeWhenDrained = () => {
    if (paused && !exited && client.bufferedAmount < resumeBelowBytes) {
      paused = false;
      terminal.resume();
    }
  };
  (terminal as IPty & ErrorSource).on('error', (error: unknown) => {
    if (!isExpectedReadError(error)) fail(error);
  });
  terminal.onData((output) => {
    if (client.readyState !== WebSocket.OPEN) return;
    client.send(output, resumeWhenDrained);
    if (!paused && client.bufferedAmount > pauseAboveBytes) {
      paused = true;
      terminal.pause();
    }
  });
  terminal.onExit(() => {
    exited = true;
    if (client.readyState === WebSocket.OPEN) client.close(1000, 'session ended');
  });
  const inputBudget = createInputBudget();
  client.on('message', (data, isBinary) => {
    if (exited) return;
    const message = isBinary || !Buffer.isBuffer(data) ? null : parseMessage(data.toString('utf8'));
    if (message === null) {
      client.close(1008);
      return;
    }
    try {
      if (message.type === 'input') {
        if (!inputBudget.spend(Buffer.byteLength(message.data))) {
          client.close(1008, 'input too fast');
          return;
        }
        terminal.write(message.data);
      } else {
        terminal.resize(message.cols, message.rows);
      }
    } catch (error) {
      fail(error);
    }
  });
  client.on('close', () => {
    if (!exited) terminal.kill();
  });
}

function isExpectedReadError(error: unknown): boolean {
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && (code.includes('EIO') || code.includes('EAGAIN'));
}

function createInputBudget(): { readonly spend: (bytes: number) => boolean } {
  let available = inputBytesPerSecond;
  let refilledAt = Date.now();
  return {
    spend: (bytes) => {
      const now = Date.now();
      available = Math.min(
        inputBytesPerSecond,
        available + ((now - refilledAt) / 1000) * inputBytesPerSecond,
      );
      refilledAt = now;
      if (bytes > available) return false;
      available -= bytes;
      return true;
    },
  };
}

type ClientMessage =
  | { readonly type: 'input'; readonly data: string }
  | { readonly type: 'resize'; readonly cols: number; readonly rows: number };

function parseMessage(text: string): ClientMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const message = parsed as Record<string, unknown>;
  if (message['type'] === 'input' && typeof message['data'] === 'string') {
    return { type: 'input', data: message['data'] };
  }
  const { cols, rows } = message;
  if (
    message['type'] === 'resize' &&
    typeof cols === 'number' &&
    typeof rows === 'number' &&
    inRange(cols, colsRange) &&
    inRange(rows, rowsRange)
  ) {
    return { type: 'resize', cols, rows };
  }
  return null;
}
