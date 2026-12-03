import { getSession } from '@tracker/core';
import { HttpError } from './http-json.ts';
import { ok, type RouteContext, type RouteResult } from './routes.ts';
import { refuseUnverifiable } from './send-steps.ts';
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
  const session = getSession(db, sessionId);
  if (session.state !== 'ended' && (session.tmuxTarget === null || session.tmuxSocket === null)) {
    throw new HttpError(
      409,
      'The session runs outside tmux, so the board cannot continue it',
      'outside-tmux',
    );
  }
  const found = await sessionProcessOf(db, env, processes, session);
  if (found.state === 'ended') {
    throw new HttpError(409, 'The session has ended; resume it instead', 'session-ended');
  }
  const unavailable = found.claudePid === null ? (processes.checksUnavailable?.() ?? null) : null;
  if (unavailable !== null) refuseUnverifiable(unavailable);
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
