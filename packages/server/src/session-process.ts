import { getSession } from '@tracker/core';
import { HttpError } from './http-json.ts';
import { ok, type RouteContext, type RouteResult } from './routes.ts';
import { sessionProcessOf } from './session-pane.ts';

export async function reportSessionProcess(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  const session = getSession(context.db, sessionId);
  const { state } = await sessionProcessOf(context.db, context.env, context.processes, session);
  return ok({ state });
}

export async function continueSessionProcess(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  const { db, env, processes } = context;
  const found = await sessionProcessOf(db, env, processes, getSession(db, sessionId));
  if (found.state === 'ended') {
    throw new HttpError(409, 'The session has ended; resume it instead', 'session-ended');
  }
  if (found.claudePid === null) {
    throw new HttpError(
      409,
      'The session pane runs another program, so the board left it alone',
      'pane-not-session',
    );
  }
  if (found.state === 'stopped') {
    try {
      processes.continueProcess(found.claudePid);
    } catch {
      return ok({ state: processes.read(found.claudePid) === null ? 'ended' : 'stopped' });
    }
  }
  return ok({ state: processes.read(found.claudePid)?.stopped === true ? 'stopped' : 'running' });
}
