import {
  boardProxy,
  isTourSession,
  launchProxyOf,
  type ProxySetting,
  type ProxyStatus,
  type SessionProxy,
  type SessionProxyChoice,
  type SessionRestart,
  type StaleSession,
  sessionProxyChoice,
  sessionsFollowingBoardProxy,
  setBoardProxy,
} from '@tracker/core';
import { sessionIdParam } from './fields.ts';
import { HttpError, type JsonObject } from './http-json.ts';
import { proxySettingFrom, proxyViewOf } from './proxy.ts';
import { checkProxy } from './proxy-check.ts';
import { expectedProxyOf, proxyStatusOf } from './proxy-status.ts';
import { ok, type Route, type RouteContext, type RouteResult } from './routes.ts';
import {
  restartWithNewProxy,
  type SessionRun,
  saveSessionProxyChoice,
  sessionRunOf,
} from './session-launch.ts';

const sessionProxyRoute = (suffix: string) => new RegExp(`^/api/sessions/([^/]+)/proxy${suffix}$`);

function sessionOf(context: RouteContext): string {
  return sessionIdParam(context.params, 0, 'session');
}

function proxyStatusOfRun(
  context: RouteContext,
  sessionId: string,
  run: SessionRun,
): ProxyStatus | null {
  if (run.environment === null) return null;
  const expected = expectedProxyOf(launchProxyOf(context.db, sessionId), context.env);
  return proxyStatusOf(run.environment, expected);
}

async function staleSessionsOf(context: RouteContext): Promise<StaleSession[]> {
  const stale: StaleSession[] = [];
  for (const session of sessionsFollowingBoardProxy(context.db)) {
    if (isTourSession(context.db, session.id)) continue;
    const run = await sessionRunOf(context, session.id);
    if (proxyStatusOfRun(context, session.id, run)?.matchesSaved === false) {
      stale.push({ ...session, outsideBoard: run.outsideBoard });
    }
  }
  return stale;
}

async function boardProxyAnswer(context: RouteContext): Promise<RouteResult> {
  const proxy = boardProxy(context.db);
  return ok({
    proxy: proxy === null ? null : proxyViewOf(proxy),
    staleSessions: await staleSessionsOf(context),
  });
}

async function restartStaleSessions(context: RouteContext): Promise<RouteResult> {
  const sessions: SessionRestart[] = [];
  for (const { id, title, outsideBoard } of await staleSessionsOf(context)) {
    if (outsideBoard) continue;
    try {
      await restartWithNewProxy(context, id);
      sessions.push({ id, title, error: null });
    } catch (error) {
      sessions.push({ id, title, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return ok({ sessions });
}

function storedProxyToCheck(context: RouteContext): ProxySetting | null {
  const sessionId = context.body['sessionId'];
  if (sessionId === undefined || sessionId === null) return boardProxy(context.db);
  if (typeof sessionId !== 'string') throw new HttpError(400, 'sessionId must be a string');
  return customOf(sessionProxyChoice(context.db, sessionId));
}

async function checkProxyOfBody(context: RouteContext): Promise<RouteResult> {
  const proxy = proxySettingFrom(context.body, storedProxyToCheck(context));
  return ok(await checkProxy(proxy.url, context.proxyCheckTarget));
}

function customOf(choice: SessionProxyChoice): ProxySetting | null {
  return choice.kind === 'custom' ? choice.proxy : null;
}

function choiceFrom(body: JsonObject, stored: SessionProxyChoice): SessionProxyChoice {
  switch (body['kind']) {
    case 'board-default':
      return { kind: 'board-default' };
    case 'off':
      return { kind: 'off' };
    case 'custom':
      return { kind: 'custom', proxy: proxySettingFrom(body, customOf(stored)) };
    default:
      throw new HttpError(400, 'kind must be board-default, off or custom');
  }
}

async function sessionProxy(context: RouteContext, sessionId: string): Promise<RouteResult> {
  const choice = sessionProxyChoice(context.db, sessionId);
  const custom = customOf(choice);
  const board = boardProxy(context.db);
  const run = await sessionRunOf(context, sessionId);
  const answer: SessionProxy = {
    kind: choice.kind,
    custom: custom === null ? null : proxyViewOf(custom),
    boardDefault: board === null ? null : proxyViewOf(board),
    running: run.running,
    status: proxyStatusOfRun(context, sessionId, run),
  };
  return ok(answer);
}

export const proxyRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/proxy$/,
    changesData: false,
    access: 'full-access',
    handle: (context) => boardProxyAnswer(context),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/proxy$/,
    changesData: false,
    access: 'full-access',
    handle: (context) => {
      setBoardProxy(context.db, proxySettingFrom(context.body, boardProxy(context.db)));
      return boardProxyAnswer(context);
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/proxy$/,
    changesData: false,
    access: 'full-access',
    handle: (context) => {
      setBoardProxy(context.db, null);
      return boardProxyAnswer(context);
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/proxy\/check$/,
    changesData: false,
    access: 'full-access',
    handle: (context) => checkProxyOfBody(context),
  },
  {
    method: 'POST',
    pattern: /^\/api\/proxy\/restart-sessions$/,
    changesData: true,
    access: 'full-access',
    handle: (context) => restartStaleSessions(context),
  },
  {
    method: 'GET',
    pattern: sessionProxyRoute(''),
    changesData: false,
    access: 'full-access',
    handle: (context) => sessionProxy(context, sessionOf(context)),
  },
  {
    method: 'PUT',
    pattern: sessionProxyRoute(''),
    changesData: false,
    access: 'full-access',
    handle: async (context) => {
      const sessionId = sessionOf(context);
      const choice = choiceFrom(context.body, sessionProxyChoice(context.db, sessionId));
      await saveSessionProxyChoice(context, sessionId, choice);
      return await sessionProxy(context, sessionId);
    },
  },
  {
    method: 'POST',
    pattern: sessionProxyRoute('/restart'),
    changesData: true,
    access: 'full-access',
    handle: (context) => restartWithNewProxy(context, sessionOf(context)),
  },
];
