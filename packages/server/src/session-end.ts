import { getSession } from '@tracker/core';
import { ok, type RouteContext, type RouteResult } from './routes.ts';
import { paneRunningSession } from './session-pane.ts';
import { refuseUnreachable } from './session-pause.ts';
import { releaseSessionBot } from './telegram/session-bot.ts';
import { pasteIntoPane, sendKeyToPane } from './tmux.ts';

const exitCommand = '/exit';

export async function endSessionFromBoard(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  const { db, env, processes, sends } = context;
  return await sends.hold(sessionId, async () => {
    const session = getSession(db, sessionId);
    const pane = await paneRunningSession(db, env, processes, session);
    if (pane.kind === 'unverifiable') refuseUnreachable({ unverifiable: pane.reason });
    if (pane.kind !== 'session-pane') refuseUnreachable(pane.kind);
    await sendKeyToPane(pane.tmux, pane.paneId, 'C-c');
    await pasteIntoPane(pane.tmux, pane.paneId, exitCommand);
    releaseSessionBot(db, sessionId);
    return ok(getSession(db, sessionId));
  });
}
