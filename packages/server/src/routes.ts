import type { IncomingMessage } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import type { LaunchStage, Viewer } from '@tracker/core/types';
import type { AccountService } from './account.ts';
import type { ProcessTable, StopOutcome } from './claude-process.ts';
import type { ClientErrorLog } from './client-error-log.ts';
import type { DesktopFiles } from './desktop-files.ts';
import type { DeviceAccess } from './device-access.ts';
import type { DownloadTickets } from './download-tickets.ts';
import type { JsonObject } from './http-json.ts';
import type { KeyedLock } from './keyed-lock.ts';
import type { MachineSessionScanner } from './machine-sessions.ts';
import type { ProxyCheckTarget } from './proxy-check.ts';
import type { Reach, ReachAccess } from './reach.ts';
import type { RelayServer } from './relay-deploy/relay-server.ts';
import type { ReleaseWatch } from './release-watch.ts';
import type { RemoteAccess } from './remote-access.ts';
import type { DeviceLaunches } from './session-allowance.ts';
import type { SignInLinks } from './sign-in-links.ts';
import type { Statistics } from './statistics.ts';
import type { BotGreeter } from './telegram/bot-greeting.ts';
import type { BotMenuKeeper } from './telegram/bot-menu.ts';
import type { BotPool } from './telegram/bot-pool.ts';
import type { ProfileUpdater } from './telegram/profile-updater.ts';
import type { TelegramAccount } from './telegram/telegram-account.ts';
import type { TerminalTheme } from './terminal-theme.ts';
import type { Tmux } from './tmux.ts';

export interface RouteContext {
  readonly db: DatabaseSync;
  readonly params: readonly string[];
  readonly body: JsonObject;
  readonly query: URLSearchParams;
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
  readonly home: string;
  readonly telegram: TelegramAccount;
  readonly bots: BotPool;
  readonly greetings: BotGreeter;
  readonly botMenus: BotMenuKeeper;
  readonly profileUpdater: ProfileUpdater;
  readonly rawBody: Buffer | null;
  readonly request: IncomingMessage;
  readonly contentType: string | null;
  readonly remote: RemoteAccess;
  readonly devices: DeviceAccess;
  readonly relayServer: RelayServer;
  readonly viewer: Viewer;
  readonly reach: Reach;
  readonly account: AccountService;
  readonly proxyCheckTarget: ProxyCheckTarget;
  readonly downloadTickets: DownloadTickets;
  readonly desktopFiles: DesktopFiles;
  readonly signInLinks: SignInLinks;
  readonly boardToken: string;
  readonly clientErrors: ClientErrorLog;
  readonly release: ReleaseWatch;
  readonly statistics: Statistics;
}

export interface ServedFile {
  readonly path: string;
  readonly size: number;
  readonly headers: Readonly<Record<string, string>>;
}

export interface RouteResult {
  readonly status: number;
  readonly body: unknown;
  readonly file?: { readonly contentType: string; readonly data: Buffer };
  readonly servedFile?: ServedFile;
  readonly redirect?: { readonly location: string };
  readonly notModified?: { readonly headers: Readonly<Record<string, string>> };
}

export type RouteAccess = ReachAccess | 'anyone' | 'board-machine';

export interface Route {
  readonly method: string;
  readonly pattern: RegExp;
  readonly changesData: boolean;
  readonly rawBodyLimit?: number;
  readonly streamsBody?: boolean;
  readonly automatic?: boolean;
  readonly access: RouteAccess;
  readonly handle: (context: RouteContext) => RouteResult | Promise<RouteResult>;
}

export interface RouteMatch {
  readonly route: Route;
  readonly params: readonly string[];
}

export function findRoute(
  routes: readonly Route[],
  method: string,
  pathname: string,
): RouteMatch | null {
  for (const route of routes) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(pathname);
    if (match !== null) return { route, params: match.slice(1) };
  }
  return null;
}

export function ok(body: unknown): RouteResult {
  return { status: 200, body };
}

export function created(body: unknown): RouteResult {
  return { status: 201, body };
}
