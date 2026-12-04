import type { DatabaseSync } from 'node:sqlite';
import { getSession, telegramBotOfSession } from '@tracker/core';
import type { ProcessTable } from './claude-process.ts';
import { ok, type RouteContext, type RouteResult } from './routes.ts';
import { paneRunningSession } from './session-pane.ts';
import { refuseUnreachable } from './session-pause.ts';
import { releaseSessionBot } from './telegram/session-bot.ts';
import { pasteIntoPane, sendKeyToPane } from './tmux.ts';

const exitCommand = '/exit';
const exitWatchMs = 60_000;
const exitPollMs = 250;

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
    const bot = telegramBotOfSession(db, sessionId);
    if (bot !== null) {
      releaseBotOnceExited(db, processes, sessionId, bot.telegramBotId, pane.claudePid);
    }
    return ok(getSession(db, sessionId));
  });
}

function releaseBotOnceExited(
  db: DatabaseSync,
  processes: ProcessTable,
  sessionId: string,
  telegramBotId: string,
  claudePid: number,
): void {
  const deadline = Date.now() + exitWatchMs;
  const check = () => {
    try {
      if (processes.read(claudePid) === null) {
        if (db.isOpen && getSession(db, sessionId).claudePid === claudePid) {
          releaseSessionBot(db, sessionId, telegramBotId);
        }
        return;
      }
    } catch {
      return;
    }
    if (Date.now() < deadline) setTimeout(check, exitPollMs).unref();
  };
  check();
}
