import { appendFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, hostname } from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import type { Duplex } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  AttachmentNotFound,
  AttachmentNotPending,
  beatBoardHeartbeat,
  boardHeartbeatMs,
  boardProxy,
  CardNotFound,
  claudeProjectsFolder,
  DatabaseNewerThanThisTabline,
  DeviceNotFound,
  DoneStepNotPausable,
  databasePath,
  ensureSchemaNotNewer,
  errorLogPath,
  getSession,
  InvalidSessionIcon,
  installKindOf,
  LaunchProfileNotFound,
  NoteNotFound,
  openDatabase,
  PlanItemNotFound,
  PlanListNameInvalid,
  PlanListNotFound,
  ProjectNotFound,
  packageReleaseNotes,
  packageVersion,
  QuestionAnswersInvalid,
  SessionFileNotFound,
  SessionNotFound,
  SessionQuestionNotFound,
  SpaceFolderInvalid,
  SpaceNameMissing,
  SpaceNeedsFolder,
  SpaceNotFound,
  SubstepNotFound,
  stopBoardHeartbeat,
  TelegramSignInRefused,
  TooManyAttachments,
  TrackerError,
  telegramBotsEnabled,
} from '@tracker/core';
import type { LaunchStage } from '@tracker/core/types';
import { type AccountService, createAccountService } from './account.ts';
import { apiRoutes } from './api.ts';
import { sweepAttachments } from './attachment-sweep.ts';
import { autoSendBatchMs, createAutoSender } from './auto-send.ts';
import { reclaimBotOfDoneCard } from './bot-reclaim.ts';
import { type ChangeFeed, createChangeFeed, rejectUpgrade } from './change-feed.ts';
import {
  claudeStopTimeoutMs,
  type ProcessTable,
  processTableOfThisSystem,
  type StopOutcome,
  stopClaudeProcess,
} from './claude-process.ts';
import { type ClientErrorLog, createClientErrorLog } from './client-error-log.ts';
import { createDesktopFiles, type DesktopFiles } from './desktop-files.ts';
import { createDeviceAccess, type DeviceAccess } from './device-access.ts';
import {
  createDownloadTickets,
  type DownloadTickets,
  defaultDownloadTicketLifetimeMs,
} from './download-tickets.ts';
import { createGuard, type Guard, type Requester, requesterOf } from './guard.ts';
import { HttpError, readJsonObject, readRawBody, sendFile, sendJson } from './http-json.ts';
import { createKeyedLock, type KeyedLock } from './keyed-lock.ts';
import { loopback } from './loopback.ts';
import { createMachineSessionScanner, type MachineSessionScanner } from './machine-sessions.ts';
import { anthropicCheckTarget, type ProxyCheckTarget } from './proxy-check.ts';
import { guardReach, type Reach, reachOfDeviceId, reachOfRequester, seesSession } from './reach.ts';
import { startReconciling } from './reconcile.ts';
import {
  createRelayServer,
  type DomainResolver,
  type RelayServer,
} from './relay-deploy/relay-server.ts';
import {
  type LatestRelease,
  npmLatestRelease,
  type ReleaseWatch,
  releaseCheckMs,
  startReleaseWatch,
} from './release-watch.ts';
import { createRemoteAccess, type RemoteAccess } from './remote-access.ts';
import {
  createRemoteAdmission,
  deviceNotPaired,
  deviceNotPairedReason,
  type RemoteAdmission,
} from './remote-admission.ts';
import { onlyOnBoardMachine } from './remote-api.ts';
import {
  findRoute,
  type Route,
  type RouteAccess,
  type RouteContext,
  type RouteResult,
} from './routes.ts';
import { deliverSteps } from './send-steps.ts';
import { streamServedFile } from './served-file.ts';
import {
  type DeviceLaunches,
  forgetLaunchesOutsideReach,
  launchedTargetInReach,
} from './session-allowance.ts';
import { CardLaunchFailed } from './session-launch.ts';
import { defaultResumeCheckMs, startResumingAfterUsageReset } from './session-pause.ts';
import { createSignInLinks, type SignInLinks, signInLinkLifetimeMs } from './sign-in-links.ts';
import { isServableFile, serveStatic } from './static-files.ts';
import {
  actionNameOf,
  createStatistics,
  failureReasonOf,
  type Statistics,
  type StatisticsSink,
  statisticsSinkOf,
} from './statistics.ts';
import { readTelegramAccount } from './telegram/account-file.ts';
import { type BotApi, botApiOf } from './telegram/bot-api.ts';
import { createBotChatOpener } from './telegram/bot-chat.ts';
import { type BotGreeter, createBotGreeter } from './telegram/bot-greeting.ts';
import { type BotMenuKeeper, createBotMenuKeeper } from './telegram/bot-menu.ts';
import { type BotPool, type BotPoolWaits, createBotPool } from './telegram/bot-pool.ts';
import { telegramPrerequisites } from './telegram/prerequisites.ts';
import {
  createProfileUpdater,
  type ProfileUpdater,
  profileHooksOf,
} from './telegram/profile-updater.ts';
import { botSessionNameOf } from './telegram/session-bot.ts';
import {
  createTelegramAccount,
  defaultSessionCheckWaitMs,
  type TelegramAccount,
} from './telegram/telegram-account.ts';
import type { TelegramConnector } from './telegram/telegram-connection.ts';
import { mtprotoHost, telegramProxyOf } from './telegram/telegram-proxy.ts';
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
  readonly telegramConnector?: TelegramConnector;
  readonly telegramCheckWaitMs?: number;
  readonly botPoolWaits?: BotPoolWaits;
  readonly botApi?: BotApi;
  readonly resolveDomain?: DomainResolver;
  readonly relayUrlOf?: (domain: string) => string;
  readonly proxyCheckTarget?: ProxyCheckTarget;
  readonly downloadTicketLifetimeMs?: number;
  readonly desktopFiles?: DesktopFiles;
  readonly latestRelease?: LatestRelease | null;
  readonly statisticsSink?: StatisticsSink | null;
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
  readonly launchStages: Map<number, LaunchStage[]>;
  readonly deviceLaunches: DeviceLaunches;
  readonly machineSessions: MachineSessionScanner;
  readonly machineScanWaitMs: number;
  readonly userHome: string;
  readonly telegram: TelegramAccount;
  readonly bots: BotPool;
  readonly greetings: BotGreeter;
  readonly botMenus: BotMenuKeeper;
  readonly profileUpdater: ProfileUpdater;
  readonly remote: RemoteAccess;
  readonly devices: DeviceAccess;
  readonly relayServer: RelayServer;
  readonly account: AccountService;
  readonly proxyCheckTarget: ProxyCheckTarget;
  readonly downloadTickets: DownloadTickets;
  readonly desktopFiles: DesktopFiles;
  readonly signInLinks: SignInLinks;
  readonly boardToken: string;
  readonly clientErrors: ClientErrorLog;
  readonly statistics: Statistics;
  readonly release: ReleaseWatch;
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
  sweepAttachments(db, (error) => {
    logFailure(options.home, error);
  });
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
  const stopBeating = startBoardHeartbeat(options.home, port);
  const url = `http://${loopback}:${String(port)}`;
  const stopTimeoutMs = options.claudeStopTimeoutMs ?? claudeStopTimeoutMs;
  const userHome = env['HOME'] ?? homedir();
  const telegram = createTelegramAccount({
    home: options.home,
    connect: options.telegramConnector ?? connectThroughTeleproto,
    proxy: () => telegramProxyOf(boardProxy(db), env, mtprotoHost),
    logFailure: (error) => {
      logFailure(options.home, error);
    },
    checkWaitMs: options.telegramCheckWaitMs ?? defaultSessionCheckWaitMs,
  });
  let profileUpdater: ProfileUpdater | null = null;
  const botApi = () => options.botApi ?? botApiOf(env, boardProxy(db));
  const openBotChat = createBotChatOpener({
    db,
    isSignedIn: () => telegram.readyAccount() !== null,
    startBot: telegram.startBot,
    botApi,
    logFailure: (error) => {
      logFailure(options.home, error);
    },
  });
  const tmux = createTmux(env);
  const launches = createKeyedLock();
  const bots = createBotPool({
    openChat: openBotChat,
    reclaim: (requesterSessionId, claim) =>
      reclaimBotOfDoneCard({ db, env, tmux, processes, launches }, requesterSessionId, claim),
    profile: profileHooksOf(db, () => {
      if (profileUpdater === null) throw new Error('The bot profile updater is not ready');
      return profileUpdater;
    }),
    db,
    home: options.home,
    account: () => {
      if (!telegramBotsEnabled(db)) return null;
      const { plugin, bun } = telegramPrerequisites(env, userHome);
      return plugin && bun ? telegram.readyAccount() : null;
    },
    storedUserId: () => readTelegramAccount(options.home)?.userId ?? null,
    withBotFather: telegram.withBotFather,
    logFailure: (error) => {
      logFailure(options.home, error);
    },
    ...(options.botPoolWaits === undefined ? {} : { waits: options.botPoolWaits }),
  });
  const updater = createProfileUpdater({
    db,
    home: options.home,
    run: bots.runBotFather,
    busyUntil: bots.busyUntil,
    isReady: bots.isReady,
    sessionNameOf: (sessionId) => botSessionNameOf(db, sessionId),
    logFailure: (error) => {
      logFailure(options.home, error);
    },
  });
  profileUpdater = updater;
  const greetings = createBotGreeter({
    db,
    home: options.home,
    userHome,
    botApi,
    logFailure: (error) => {
      logFailure(options.home, error);
    },
  });
  const botMenus = createBotMenuKeeper({
    db,
    botApi,
    logFailure: (error) => {
      logFailure(options.home, error);
    },
  });
  void telegram.checkStoredSession().then(() => {
    bots.keepSpare();
    updater.recheckAll();
  });
  const tunnelMark = createTunnelMark();
  const deviceLaunches: DeviceLaunches = new Map();
  const devices = createDeviceAccess({
    db,
    beforeSocketCheck: (deviceId) => {
      forgetLaunchesOutsideReach(db, deviceLaunches, deviceId, reachOfDeviceId(db, deviceId));
    },
  });
  const remote = createRemoteAccess({
    home: options.home,
    boardPort: port,
    boardToken: token,
    tunnelMark,
    admitsRemote: options.admitsRemote ?? createRemoteAdmission(devices.deviceOfToken),
    ...(options.remoteCheckMs === undefined ? {} : { checkMs: options.remoteCheckMs }),
  });
  const relayServer = createRelayServer({
    home: options.home,
    env,
    userHome,
    ...(options.resolveDomain === undefined ? {} : { resolveDomain: options.resolveDomain }),
    ...(options.relayUrlOf === undefined ? {} : { relayUrlOf: options.relayUrlOf }),
  });
  const account = createAccountService({ home: options.home, env, hostname: hostname() });
  const release = startReleaseWatch({
    current: packageVersion(),
    currentNotes: packageReleaseNotes(),
    latestRelease:
      options.latestRelease === undefined
        ? installKindOf() === 'npm-package'
          ? npmLatestRelease(env)
          : null
        : options.latestRelease,
    checkMs: releaseCheckMs,
  });
  void release.check();
  const statistics = createStatistics({
    db,
    version: packageVersion(),
    platform: process.platform,
    sink:
      options.statisticsSink === undefined
        ? statisticsSinkOf(env, installKindOf())
        : options.statisticsSink,
  });
  statistics.boardStarted();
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
    tmux,
    env,
    terminalTheme: createTerminalThemeCache(options.terminalThemeSystem ?? createSystemAccess(env)),
    stopClaude: (pid) => stopClaudeProcess(processes, pid, stopTimeoutMs),
    processes,
    claudeStopTimeoutMs: stopTimeoutMs,
    launches,
    sends,
    cardLaunches: new Map(),
    launchStages: new Map(),
    deviceLaunches,
    machineSessions: createMachineSessionScanner(
      options.claudeProjectsFolder ?? claudeProjectsFolder(env, userHome),
    ),
    machineScanWaitMs: options.machineScanWaitMs ?? defaultMachineScanWaitMs,
    userHome,
    telegram,
    bots,
    greetings,
    botMenus,
    profileUpdater: updater,
    remote,
    devices,
    relayServer,
    account,
    proxyCheckTarget: options.proxyCheckTarget ?? anthropicCheckTarget,
    desktopFiles: options.desktopFiles ?? createDesktopFiles({ platform: process.platform, env }),
    signInLinks: createSignInLinks({ lifetimeMs: signInLinkLifetimeMs }),
    boardToken: token,
    downloadTickets: createDownloadTickets({
      lifetimeMs: options.downloadTicketLifetimeMs ?? defaultDownloadTicketLifetimeMs,
    }),
    clientErrors: createClientErrorLog({ home: options.home }),
    release,
    statistics,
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
      account.stop();
      await relayServer.stop();
      await remote.stop();
      autoSender.stop();
      stopResuming();
      stopReconciling();
      changes.stop();
      terminals.stop();
      updater.close();
      botMenus.close();
      release.stop();
      await statistics.close();
      await bots.close();
      await telegram.close();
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

const connectThroughTeleproto: TelegramConnector = async (credentials, session, proxy) => {
  const { connectTeleproto } = await import('./telegram/teleproto-connection.ts');
  return connectTeleproto(credentials, session, proxy);
};

function startBoardHeartbeat(home: string, port: number): () => void {
  const beat = () => {
    try {
      beatBoardHeartbeat(home, port);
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
    const deviceId = requester.kind === 'remote' ? requester.deviceId : null;
    const isAllowed = () =>
      url.pathname === '/events' ||
      terminalWithinReach(setup, reachOfRequester(setup.db, requester), url.searchParams);
    if (!isAllowed()) {
      rejectUpgrade(socket, 404);
      return;
    }
    if (deviceId !== null) {
      setup.devices.holdSocket(deviceId, socket, isAllowed);
      setup.devices.noteSeen(deviceId);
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

function terminalWithinReach(setup: Setup, reach: Reach, query: URLSearchParams): boolean {
  if (reach.kind === 'everything') return true;
  const sessionId = query.get('session');
  if (sessionId !== null) return seesSession(reach, sessionId);
  const target = query.get('target');
  if (target === null) return false;
  if (launchedTargetInReach(setup.db, setup.deviceLaunches, reach, target)) return true;
  return [...reach.sessionIds].some((visible) => tmuxTargetOf(setup.db, visible) === target);
}

function tmuxTargetOf(db: DatabaseSync, sessionId: string): string | null {
  try {
    return getSession(db, sessionId).tmuxTarget;
  } catch {
    return null;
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
  } catch (thrown) {
    const error = thrown instanceof CardLaunchFailed ? thrown.cause : thrown;
    const status = statusOf(error);
    if (status === 500) logFailure(setup.home, error);
    if (response.headersSent) {
      response.destroy();
      return;
    }
    if (!request.complete) response.setHeader('connection', 'close');
    sendJson(response, status, {
      error: status === 500 || !(error instanceof Error) ? 'Internal error' : error.message,
      ...(error instanceof HttpError && error.reason !== null ? { reason: error.reason } : {}),
      ...(thrown instanceof CardLaunchFailed ? { stages: thrown.stages } : {}),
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
  const reach = reachOfRequester(setup.db, requester);
  const { access } = match.route;
  if (access !== 'anyone' && access !== 'board-machine') {
    guardReach(setup.db, reach, access, match.params);
  }
  const rawBodyLimit = match.route.rawBodyLimit;
  const streamsBody = match.route.streamsBody === true;
  const rawBody =
    rawBodyLimit === undefined || request.method === 'GET'
      ? null
      : await readRawBody(request, rawBodyLimit);
  const body =
    request.method === 'GET' || rawBodyLimit !== undefined || streamsBody
      ? {}
      : await readJsonObject(request);
  const context: RouteContext = {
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
    launchStages: setup.launchStages,
    deviceLaunches: setup.deviceLaunches,
    machineSessions: setup.machineSessions,
    machineScanWaitMs: setup.machineScanWaitMs,
    userHome: setup.userHome,
    home: setup.home,
    telegram: setup.telegram,
    bots: setup.bots,
    greetings: setup.greetings,
    botMenus: setup.botMenus,
    profileUpdater: setup.profileUpdater,
    rawBody,
    request,
    contentType: request.headers['content-type'] ?? null,
    remote: setup.remote,
    devices: setup.devices,
    relayServer: setup.relayServer,
    viewer: requester.kind === 'remote' ? 'remote' : 'local',
    reach,
    account: setup.account,
    proxyCheckTarget: setup.proxyCheckTarget,
    downloadTickets: setup.downloadTickets,
    desktopFiles: setup.desktopFiles,
    signInLinks: setup.signInLinks,
    boardToken: setup.boardToken,
    clientErrors: setup.clientErrors,
    release: setup.release,
    statistics: setup.statistics,
  };
  const result = await countedAction(setup, match.route, requester.kind === 'remote', () =>
    match.route.handle(context),
  );
  if (result.redirect !== undefined) {
    response.writeHead(result.status, {
      location: result.redirect.location,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
    });
    response.end();
  } else if (result.notModified !== undefined) {
    response.writeHead(304, result.notModified.headers);
    response.end();
  } else if (result.servedFile !== undefined)
    await streamServedFile(response, result.status, result.servedFile);
  else if (result.file === undefined) sendJson(response, result.status, result.body);
  else sendFile(response, result.status, result.file);
  if (match.route.changesData) setup.announceChange();
}

async function countedAction(
  setup: Setup,
  route: Route,
  remote: boolean,
  run: () => RouteResult | Promise<RouteResult>,
): Promise<RouteResult> {
  if (route.method === 'GET' || route.automatic === true) return run();
  const startedAt = performance.now();
  const count = (status: number, reason: string | null) => {
    setup.statistics.action({
      action: actionNameOf(route),
      status,
      reason,
      durationMs: Math.round(performance.now() - startedAt),
      remote,
    });
  };
  try {
    const result = await run();
    count(result.status, null);
    return result;
  } catch (thrown) {
    const error = thrown instanceof CardLaunchFailed ? thrown.cause : thrown;
    count(statusOf(error), failureReasonOf(error));
    throw thrown;
  }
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
    if (error instanceof DatabaseNewerThanThisTabline) {
      throw new HttpError(503, error.message, 'database-newer');
    }
    throw error;
  }
}

function statusOf(error: unknown): number {
  if (error instanceof HttpError) return error.status;
  if (
    error instanceof AttachmentNotFound ||
    error instanceof CardNotFound ||
    error instanceof PlanItemNotFound ||
    error instanceof SubstepNotFound ||
    error instanceof PlanListNotFound ||
    error instanceof NoteNotFound ||
    error instanceof ProjectNotFound ||
    error instanceof SessionNotFound ||
    error instanceof SessionFileNotFound ||
    error instanceof SessionQuestionNotFound ||
    error instanceof SpaceNotFound ||
    error instanceof DeviceNotFound ||
    error instanceof LaunchProfileNotFound
  ) {
    return 404;
  }
  if (
    error instanceof AttachmentNotPending ||
    error instanceof DoneStepNotPausable ||
    error instanceof TooManyAttachments ||
    error instanceof SpaceFolderInvalid ||
    error instanceof SpaceNameMissing ||
    error instanceof PlanListNameInvalid ||
    error instanceof SpaceNeedsFolder ||
    error instanceof TelegramSignInRefused ||
    error instanceof QuestionAnswersInvalid ||
    error instanceof InvalidSessionIcon
  ) {
    return 400;
  }
  if (error instanceof TrackerError) return 409;
  return 500;
}

function logFailure(home: string, error: unknown): void {
  logLine(home, error instanceof Error ? describedError(error) : String(error));
}

function describedError(error: Error): string {
  const described = error.stack ?? `${error.name}: ${error.message}`;
  const className = error.constructor.name;
  return described.startsWith(className) ? described : `${className} ${described}`;
}

function logLine(home: string, line: string): void {
  try {
    appendFileSync(errorLogPath(home), `${new Date().toISOString()} server: ${line}\n`);
  } catch {
    return;
  }
}
