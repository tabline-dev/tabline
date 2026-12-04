import { appendFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import type { Duplex } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  beatBoardHeartbeat,
  boardHeartbeatMs,
  CardNotFound,
  claudeProjectsFolder,
  DatabaseNewerThanThisTrk,
  DeviceNotFound,
  databasePath,
  ensureSchemaNotNewer,
  errorLogPath,
  NoteNotFound,
  openDatabase,
  PlanItemNotFound,
  ProjectNotFound,
  QuestionAnswersInvalid,
  SessionNotFound,
  SessionQuestionNotFound,
  SpaceFolderInvalid,
  SpaceNameMissing,
  SpaceNeedsFolder,
  SpaceNotFound,
  stopBoardHeartbeat,
  TrackerError,
} from '@tracker/core';
import { apiRoutes } from './api.ts';
import { autoSendBatchMs, createAutoSender } from './auto-send.ts';
import { type ChangeFeed, createChangeFeed, rejectUpgrade } from './change-feed.ts';
import {
  claudeStopTimeoutMs,
  type ProcessTable,
  processTableOfThisSystem,
  type StopOutcome,
  stopClaudeProcess,
} from './claude-process.ts';
import { createDeviceAccess, type DeviceAccess } from './device-access.ts';
import { createGuard, type Guard, type Requester, requesterOf } from './guard.ts';
import { HttpError, readJsonObject, sendJson } from './http-json.ts';
import { createKeyedLock, type KeyedLock } from './keyed-lock.ts';
import { loopback } from './loopback.ts';
import { createMachineSessionScanner, type MachineSessionScanner } from './machine-sessions.ts';
import { startReconciling } from './reconcile.ts';
import { createRemoteAccess, type RemoteAccess } from './remote-access.ts';
import {
  createRemoteAdmission,
  deviceNotPaired,
  deviceNotPairedReason,
  type RemoteAdmission,
} from './remote-admission.ts';
import { onlyOnBoardMachine } from './remote-api.ts';
import { findRoute, type RouteAccess } from './routes.ts';
import { deliverSteps } from './send-steps.ts';
import { defaultResumeCheckMs, startResumingAfterUsageReset } from './session-pause.ts';
import { isServableFile, serveStatic } from './static-files.ts';
import { createTerminals, type Terminals } from './terminal.ts';
import {
  createSystemAccess,
  createTerminalThemeCache,
  type TerminalTheme,
  type TerminalThemeSystem,
} from './terminal-theme.ts';
import { createTmux, type Tmux } from './tmux.ts';
import { ensureToken } from './token.ts';
import { createTunnelMark } from './tunnel-mark.ts';

export const defaultPort = 4477;
const defaultReconcileMs = 10_000;
const defaultMachineScanWaitMs = 2000;
export const defaultWebRoot = fileURLToPath(new URL('../../web/dist/', import.meta.url));

export interface ServerOptions {
  readonly home: string;
  readonly port: number;
  readonly webRoot: string | null;
  readonly allowedOrigins?: readonly string[];
  readonly changePollMs?: number;
  readonly reconcileMs?: number;
  readonly env?: NodeJS.ProcessEnv;
  readonly maxTerminals?: number;
  readonly terminalThemeSystem?: TerminalThemeSystem;
  readonly claudeProcesses?: ProcessTable;
  readonly claudeStopTimeoutMs?: number;
  readonly autoSendBatchMs?: number;
  readonly resumeCheckMs?: number;
  readonly remoteCheckMs?: number;
  readonly admitsRemote?: RemoteAdmission;
  readonly claudeProjectsFolder?: string;
  readonly machineScanWaitMs?: number;
}

export interface RunningServer {
  readonly url: string;
  readonly loginUrl: string;
  readonly token: string;
  readonly close: () => Promise<void>;
}

interface Setup {
  readonly home: string;
  readonly db: DatabaseSync;
  readonly guard: Guard;
  readonly webRoot: string | null;
  readonly announceChange: () => void;
  readonly tmux: Tmux;
  readonly env: NodeJS.ProcessEnv;
  readonly terminalTheme: (refresh: boolean) => Promise<TerminalTheme>;
  readonly stopClaude: (pid: number) => Promise<StopOutcome>;
  readonly processes: ProcessTable;
  readonly claudeStopTimeoutMs: number;
  readonly launches: KeyedLock;
  readonly sends: KeyedLock;
  readonly cardLaunches: Map<number, string>;
  readonly machineSessions: MachineSessionScanner;
  readonly machineScanWaitMs: number;
  readonly userHome: string;
  readonly remote: RemoteAccess;
  readonly devices: DeviceAccess;
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const token = ensureToken(options.home);
  const db = openDatabase(databasePath(options.home));
  const env = options.env ?? process.env;
  const server = createServer();
  let port: number;
  try {
    port = await listen(server, options.port);
  } catch (error) {
    db.close();
    throw error;
  }
  const changes = createChangeFeed(db, options.changePollMs ?? 500, (error) => {
    logFailure(options.home, error);
  });
  const processes = options.claudeProcesses ?? processTableOfThisSystem();
  const sends = createKeyedLock();
  const stepSender = { db, env, processes, sends };
  const autoSender = createAutoSender(db, {
    batchMs: options.autoSendBatchMs ?? autoSendBatchMs,
    sends,
    deliver: (session, cardId, steps) =>
      deliverSteps(stepSender, session, cardId, steps, 'chosen-steps'),
    logRefusal: (line) => {
      logLine(options.home, line);
    },
    logFailure: (error) => {
      logFailure(options.home, error);
    },
  });
  changes.subscribe(autoSender.notice);
  autoSender.notice();
  const stopResuming = startResumingAfterUsageReset(stepSender, {
    intervalMs: options.resumeCheckMs ?? defaultResumeCheckMs,
    onChange: changes.announce,
    logRefusal: (line) => {
      logLine(options.home, line);
    },
    logFailure: (error) => {
      logFailure(options.home, error);
    },
  });
  const stopReconciling = startReconciling(
    db,
    env,
    options.reconcileMs ?? defaultReconcileMs,
    changes.announce,
    (error) => {
      logFailure(options.home, error);
    },
  );
  const terminals = createTerminals(
    db,
    env,
    (error) => {
      logFailure(options.home, error);
    },
    options.maxTerminals,
  );
  const stopBeating = startBoardHeartbeat(options.home);
  const url = `http://${loopback}:${String(port)}`;
  const stopTimeoutMs = options.claudeStopTimeoutMs ?? claudeStopTimeoutMs;
  const userHome = env['HOME'] ?? homedir();
  const tunnelMark = createTunnelMark();
  const devices = createDeviceAccess({ db });
  const remote = createRemoteAccess({
    home: options.home,
    boardPort: port,
    boardToken: token,
    tunnelMark,
    admitsRemote: options.admitsRemote ?? createRemoteAdmission(devices.deviceOfToken),
    ...(options.remoteCheckMs === undefined ? {} : { checkMs: options.remoteCheckMs }),
  });
  const setup: Setup = {
    home: options.home,
    db,
    guard: createGuard(
      loopback,
      port,
      token,
      options.allowedOrigins ?? [],
      tunnelMark,
      devices.deviceOfToken,
    ),
    webRoot: options.webRoot,
    announceChange: changes.announce,
    tmux: createTmux(env),
    env,
    terminalTheme: createTerminalThemeCache(options.terminalThemeSystem ?? createSystemAccess(env)),
    stopClaude: (pid) => stopClaudeProcess(processes, pid, stopTimeoutMs),
    processes,
    claudeStopTimeoutMs: stopTimeoutMs,
    launches: createKeyedLock(),
    sends,
    cardLaunches: new Map(),
    machineSessions: createMachineSessionScanner(
      options.claudeProjectsFolder ?? claudeProjectsFolder(env, userHome),
    ),
    machineScanWaitMs: options.machineScanWaitMs ?? defaultMachineScanWaitMs,
    userHome,
    remote,
    devices,
  };
  server.on('request', (request: IncomingMessage, response: ServerResponse) => {
    handleRequest(setup, request, response).catch((error: unknown) => {
      logFailure(setup.home, error);
      response.destroy();
    });
  });
  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    void upgrade(setup, changes, terminals, request, socket, head);
  });
  return {
    url,
    loginUrl: `${url}/#token=${token}`,
    token,
    close: async () => {
      stopBeating();
      await remote.stop();
      autoSender.stop();
      stopResuming();
      stopReconciling();
      changes.stop();
      terminals.stop();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
      db.close();
    },
  };
}

function startBoardHeartbeat(home: string): () => void {
  const beat = () => {
    try {
      beatBoardHeartbeat(home);
    } catch (error) {
      logFailure(home, error);
    }
  };
  beat();
  const timer = setInterval(beat, boardHeartbeatMs);
  timer.unref();
  return () => {
    clearInterval(timer);
    stopBoardHeartbeat(home);
  };
}

async function upgrade(
  setup: Setup,
  changes: ChangeFeed,
  terminals: Terminals,
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer,
): Promise<void> {
  socket.on('error', () => {
    socket.destroy();
  });
  try {
    const url = parseUrl(request);
    if (url.pathname !== '/events' && url.pathname !== '/term') {
      rejectUpgrade(socket, 404);
      return;
    }
    const requester = requesterOf(setup.guard, request, true);
    const refusal = refusalOfRoute(requester, 'signed-in');
    if (refusal !== null) {
      rejectUpgrade(socket, refusal.status);
      return;
    }
    if (requester.kind === 'remote' && requester.deviceId !== null) {
      setup.devices.holdSocket(requester.deviceId, socket);
      setup.devices.noteSeen(requester.deviceId);
    }
    if (url.pathname === '/events') {
      changes.accept(request, socket, head);
      return;
    }
    const outcome = await terminals.accept(request, socket, head);
    if (outcome !== 'accepted') rejectUpgrade(socket, outcome);
  } catch (error) {
    if (!(error instanceof HttpError)) logFailure(setup.home, error);
    rejectUpgrade(socket, error instanceof HttpError ? 400 : 500);
  }
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, loopback, () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

async function handleRequest(
  setup: Setup,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  try {
    await dispatch(setup, request, response);
  } catch (error) {
    const status = statusOf(error);
    if (status === 500) logFailure(setup.home, error);
    if (response.headersSent) {
      response.destroy();
      return;
    }
    sendJson(response, status, {
      error: status === 500 || !(error instanceof Error) ? 'Internal error' : error.message,
      ...(error instanceof HttpError && error.reason !== null ? { reason: error.reason } : {}),
    });
  }
}

function parseUrl(request: IncomingMessage): URL {
  try {
    return new URL(request.url ?? '/', 'http://localhost');
  } catch {
    throw new HttpError(400, 'Bad request');
  }
}

async function dispatch(
  setup: Setup,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = parseUrl(request);
  const method = request.method ?? 'GET';
  const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
  const requester = requesterOf(setup.guard, request, false);
  if (!isApi) {
    const refusal = refusalOfPage(setup, requester, method, url.pathname);
    if (refusal !== null) {
      sendJson(response, refusal.status, refusal.body);
      return;
    }
    serveStatic(method, response, setup.webRoot, url.pathname);
    return;
  }
  const match = findRoute(apiRoutes, method, url.pathname);
  const refusal = refusalOfRoute(requester, match?.route.access ?? 'signed-in');
  if (refusal !== null) {
    sendJson(response, refusal.status, refusal.body);
    return;
  }
  if (requester.kind === 'remote' && requester.deviceId !== null) {
    setup.devices.noteSeen(requester.deviceId);
  }
  refuseNewerDatabase(setup.db);
  if (match === null) throw new HttpError(404, 'No such endpoint');
  const body = request.method === 'GET' ? {} : await readJsonObject(request);
  const result = await match.route.handle({
    db: setup.db,
    params: match.params,
    body,
    query: url.searchParams,
    tmux: setup.tmux,
    env: setup.env,
    terminalTheme: setup.terminalTheme,
    stopClaude: setup.stopClaude,
    processes: setup.processes,
    claudeStopTimeoutMs: setup.claudeStopTimeoutMs,
    launches: setup.launches,
    sends: setup.sends,
    cardLaunches: setup.cardLaunches,
    machineSessions: setup.machineSessions,
    machineScanWaitMs: setup.machineScanWaitMs,
    userHome: setup.userHome,
    remote: setup.remote,
    devices: setup.devices,
    viewer: requester.kind === 'remote' ? 'remote' : 'local',
  });
  sendJson(response, result.status, result.body);
  if (match.route.changesData) setup.announceChange();
}

interface Refusal {
  readonly status: 401 | 403;
  readonly body: { readonly error: string; readonly reason?: string };
}

const forbidden: Refusal = { status: 403, body: { error: 'Forbidden' } };
const wrongToken: Refusal = { status: 401, body: { error: 'Missing or wrong token' } };
const unpairedDevice: Refusal = {
  status: 401,
  body: { error: deviceNotPaired, reason: deviceNotPairedReason },
};
const notOnBoardMachine: Refusal = { status: 403, body: { error: onlyOnBoardMachine } };

function refusalOfRoute(requester: Requester, access: RouteAccess): Refusal | null {
  if (requester.kind === 'refused') return forbidden;
  if (access === 'anyone') return null;
  if (requester.kind === 'local') return requester.signedIn ? null : wrongToken;
  if (access === 'board-machine') return notOnBoardMachine;
  return requester.deviceId === null ? unpairedDevice : null;
}

function refusalOfPage(
  setup: Setup,
  requester: Requester,
  method: string,
  pathname: string,
): Refusal | null {
  if (requester.kind === 'refused') return forbidden;
  if (requester.kind === 'local' || requester.deviceId !== null) return null;
  const isRead = method === 'GET' || method === 'HEAD';
  if (isRead && (pathname === '/pair' || isServableFile(setup.webRoot, pathname))) return null;
  return unpairedDevice;
}

function refuseNewerDatabase(db: DatabaseSync): void {
  try {
    ensureSchemaNotNewer(db);
  } catch (error) {
    if (error instanceof DatabaseNewerThanThisTrk) {
      throw new HttpError(503, error.message, 'database-newer');
    }
    throw error;
  }
}

function statusOf(error: unknown): number {
  if (error instanceof HttpError) return error.status;
  if (
    error instanceof CardNotFound ||
    error instanceof PlanItemNotFound ||
    error instanceof NoteNotFound ||
    error instanceof ProjectNotFound ||
    error instanceof SessionNotFound ||
    error instanceof SessionQuestionNotFound ||
    error instanceof SpaceNotFound ||
    error instanceof DeviceNotFound
  ) {
    return 404;
  }
  if (
    error instanceof SpaceFolderInvalid ||
    error instanceof SpaceNameMissing ||
    error instanceof SpaceNeedsFolder ||
    error instanceof QuestionAnswersInvalid
  ) {
    return 400;
  }
  if (error instanceof TrackerError) return 409;
  return 500;
}

function logFailure(home: string, error: unknown): void {
  logLine(home, error instanceof Error ? (error.stack ?? error.message) : String(error));
}

function logLine(home: string, line: string): void {
  try {
    appendFileSync(errorLogPath(home), `${new Date().toISOString()} server: ${line}\n`);
  } catch {
    return;
  }
}
