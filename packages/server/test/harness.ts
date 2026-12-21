import { type IncomingHttpHeaders, request } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { databasePath, openDatabase, TelegramRequestFailed } from '@tracker/core';
import { onTestFinished } from 'vitest';
import type { ProcessTable } from '../src/claude-process.ts';
import type { DesktopFiles } from '../src/desktop-files.ts';
import { startServer } from '../src/index.ts';
import type { ProxyCheckTarget } from '../src/proxy-check.ts';
import type { LatestRelease } from '../src/release-watch.ts';
import type { RemoteAdmission } from '../src/remote-admission.ts';
import type { StatisticsSink } from '../src/statistics.ts';
import type { BotApi } from '../src/telegram/bot-api.ts';
import type { BotPoolWaits } from '../src/telegram/bot-pool.ts';
import type { TelegramConnector } from '../src/telegram/telegram-connection.ts';
import type { TerminalThemeSystem } from '../src/terminal-theme.ts';
import { noProcesses } from './process-harness.ts';
import { tempFolder } from './temp-folder.ts';

const neverReconcileMs = 2 ** 31 - 1;

export interface ApiResponse {
  readonly status: number;
  readonly body: unknown;
}

export interface TestServer {
  readonly url: string;
  readonly token: string;
  readonly home: string;
  readonly seed: DatabaseSync;
  readonly close: () => Promise<void>;
  readonly api: (method: string, path: string, body?: unknown) => Promise<ApiResponse>;
}

export interface TestServerOptions {
  readonly home?: string;
  readonly port?: number;
  readonly webRoot?: string | null;
  readonly allowedOrigins?: readonly string[];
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
  readonly resolveDomain?: (name: string) => Promise<readonly string[]>;
  readonly relayUrlOf?: (domain: string) => string;
  readonly proxyCheckTarget?: ProxyCheckTarget;
  readonly downloadTicketLifetimeMs?: number;
  readonly desktopFiles?: DesktopFiles;
  readonly latestRelease?: LatestRelease | null;
  readonly statisticsSink?: StatisticsSink | null;
}

const unreachableCheckTarget: ProxyCheckTarget = {
  host: '127.0.0.1',
  port: 9,
  upstreamTls: {},
  proxyTls: {},
  timeoutMs: 1000,
};

const botApiOutOfReach: BotApi = {
  sendMessage: () => Promise.reject(new Error('Tests never reach the Bot API')),
  sendDocument: () => Promise.reject(new Error('Tests never reach the Bot API')),
  getUpdates: () => Promise.reject(new Error('Tests never reach the Bot API')),
  getPrivateChatCommands: () => Promise.reject(new Error('Tests never reach the Bot API')),
  setPrivateChatCommands: () => Promise.reject(new Error('Tests never reach the Bot API')),
};

const noDesktop: DesktopFiles = {
  available: false,
  open: () => Promise.reject(new Error('Tests never open a program')),
};

const telegramOutOfReach: TelegramConnector = () =>
  Promise.reject(
    new TelegramRequestFailed('UNREACHABLE', null, {
      cause: new Error('Tests never reach Telegram'),
    }),
  );

export function isolatedEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    TMUX: undefined,
    https_proxy: undefined,
    HTTPS_PROXY: undefined,
    http_proxy: undefined,
    HTTP_PROXY: undefined,
    all_proxy: undefined,
    ALL_PROXY: undefined,
    no_proxy: undefined,
    NO_PROXY: undefined,
    TABLINE_TMUX_SOCKET: `tabline-test-unused-${String(process.pid)}`,
    TABLINE_CLAUDE: '/nonexistent/claude',
    TABLINE_CLOUD_URL: 'http://127.0.0.1:9',
  };
}

export function tempHome(): string {
  return tempFolder('tabline-server-');
}

export async function startTestServer(options: TestServerOptions = {}): Promise<TestServer> {
  const home = options.home ?? tempHome();
  const server = await startServer({
    home,
    port: options.port ?? 0,
    webRoot: options.webRoot ?? null,
    allowedOrigins: options.allowedOrigins ?? [],
    changePollMs: 50,
    reconcileMs: neverReconcileMs,
    env: options.env ?? isolatedEnv(),
    ...(options.maxTerminals === undefined ? {} : { maxTerminals: options.maxTerminals }),
    ...(options.terminalThemeSystem === undefined
      ? {}
      : { terminalThemeSystem: options.terminalThemeSystem }),
    claudeProcesses: options.claudeProcesses ?? noProcesses(),
    statisticsSink: options.statisticsSink ?? null,
    proxyCheckTarget: options.proxyCheckTarget ?? unreachableCheckTarget,
    ...(options.claudeStopTimeoutMs === undefined
      ? {}
      : { claudeStopTimeoutMs: options.claudeStopTimeoutMs }),
    ...(options.autoSendBatchMs === undefined ? {} : { autoSendBatchMs: options.autoSendBatchMs }),
    ...(options.resumeCheckMs === undefined ? {} : { resumeCheckMs: options.resumeCheckMs }),
    ...(options.remoteCheckMs === undefined ? {} : { remoteCheckMs: options.remoteCheckMs }),
    ...(options.admitsRemote === undefined ? {} : { admitsRemote: options.admitsRemote }),
    ...(options.downloadTicketLifetimeMs === undefined
      ? {}
      : { downloadTicketLifetimeMs: options.downloadTicketLifetimeMs }),
    claudeProjectsFolder: options.claudeProjectsFolder ?? tempFolder('tabline-no-transcripts-'),
    desktopFiles: options.desktopFiles ?? noDesktop,
    latestRelease: options.latestRelease ?? null,
    ...(options.machineScanWaitMs === undefined
      ? {}
      : { machineScanWaitMs: options.machineScanWaitMs }),
    telegramConnector: options.telegramConnector ?? telegramOutOfReach,
    ...(options.telegramCheckWaitMs === undefined
      ? {}
      : { telegramCheckWaitMs: options.telegramCheckWaitMs }),
    ...(options.botPoolWaits === undefined ? {} : { botPoolWaits: options.botPoolWaits }),
    botApi: options.botApi ?? botApiOutOfReach,
    resolveDomain: options.resolveDomain ?? (() => Promise.resolve([])),
    relayUrlOf: options.relayUrlOf ?? (() => 'http://127.0.0.1:9'),
  });
  const seed = openDatabase(databasePath(home));
  let closing: Promise<void> | null = null;
  const close = () => {
    closing ??= server.close();
    return closing;
  };
  onTestFinished(async () => {
    seed.close();
    await close();
  });
  return {
    url: server.url,
    token: server.token,
    home,
    seed,
    close,
    api: async (method, path, body) => {
      const response = await fetch(`${server.url}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${server.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? null : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    },
  };
}

export interface RawRequest {
  readonly method?: string;
  readonly path: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export function rawRequest(
  url: string,
  options: RawRequest,
): Promise<{ status: number; body: string; headers: IncomingHttpHeaders }> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: target.hostname,
        port: target.port,
        method: options.method ?? 'GET',
        path: options.path,
        headers: options.headers ?? {},
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          body += chunk;
        });
        response.on('end', () => {
          resolve({ status: response.statusCode ?? 0, body, headers: response.headers });
        });
      },
    );
    outgoing.on('error', reject);
    outgoing.end();
  });
}
