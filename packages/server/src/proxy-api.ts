import type { DatabaseSync } from 'node:sqlite';
import {
  boardProxy,
  type ProxySetting,
  type SessionProxy,
  type SessionProxyChoice,
  sessionProxyChoice,
  setBoardProxy,
} from '@tracker/core';
import { sessionIdParam } from './fields.ts';
import { HttpError, type JsonObject } from './http-json.ts';
import { proxySettingFrom, proxyViewOf } from './proxy.ts';
import { ok, type Route, type RouteContext, type RouteResult } from './routes.ts';
import { restartWithNewProxy, saveSessionProxyChoice, sessionRuns } from './session-launch.ts';

const sessionProxyRoute = (suffix: string) => new RegExp(`^/api/sessions/([^/]+)/proxy${suffix}$`);

function sessionOf(context: RouteContext): string {
  return sessionIdParam(context.params, 0, 'session');
}

function boardProxyAnswer(db: DatabaseSync): RouteResult {
  const proxy = boardProxy(db);
  return ok({ proxy: proxy === null ? null : proxyViewOf(proxy) });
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
  const answer: SessionProxy = {
    kind: choice.kind,
    custom: custom === null ? null : proxyViewOf(custom),
    boardDefault: board === null ? null : proxyViewOf(board),
    running: await sessionRuns(context, sessionId),
  };
  return ok(answer);
}

export const proxyRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/proxy$/,
    changesData: false,
    access: 'full-access',
    handle: ({ db }) => boardProxyAnswer(db),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/proxy$/,
    changesData: false,
    access: 'full-access',
    handle: ({ db, body }) => {
      setBoardProxy(db, proxySettingFrom(body, boardProxy(db)));
      return boardProxyAnswer(db);
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/proxy$/,
    changesData: false,
    access: 'full-access',
    handle: ({ db }) => {
      setBoardProxy(db, null);
      return boardProxyAnswer(db);
    },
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
