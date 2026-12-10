import { randomUUID } from 'node:crypto';
import { realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ensureTourDemo,
  recordSession,
  removeTourDemo,
  type Session,
  sessionsOfCard,
  setSessionState,
  setWelcomeDismissed,
  type TourDemo,
  tourDemoOf,
  welcomeDismissed,
} from '@tracker/core';
import type { TourState } from '@tracker/core/types';
import type { ProcessTable } from './claude-process.ts';
import { HttpError } from './http-json.ts';
import { created, ok, type Route, type RouteContext, type RouteResult } from './routes.ts';
import { requireTmux } from './session-launch.ts';
import { livePaneOfSession } from './session-pane.ts';
import {
  exactTarget,
  isBoardSessionName,
  LaunchFailure,
  launchSessionAsync,
  paneOfSessionAsync,
  tmuxAt,
} from './tmux.ts';

export const tourProgramPath = fileURLToPath(new URL('./tour-session.ts', import.meta.url));

export function seeingTourSessionsAsClaude(table: ProcessTable): ProcessTable {
  return {
    ...table,
    read: (pid) => {
      const entry = table.read(pid);
      if (entry === null || entry.commandLine[1] !== tourProgramPath) return entry;
      return { ...entry, commandLine: ['claude'] };
    },
  };
}

function tourFolderOf(home: string): string {
  return join(home, 'tour');
}

function tourStateOf(context: RouteContext): TourState {
  const demo = tourDemoOf(context.db);
  return {
    welcomeDismissed: welcomeDismissed(context.db),
    demo: demo === null ? null : { spaceId: demo.spaceId, cardId: demo.cardId },
  };
}

async function liveTourSession(context: RouteContext, cardId: number): Promise<Session | null> {
  for (const session of sessionsOfCard(context.db, cardId)) {
    if ((await livePaneOfSession(context.env, session)) !== null) return session;
  }
  return null;
}

async function launchTourSession(context: RouteContext, demo: TourDemo): Promise<RouteResult> {
  const sessionId = randomUUID();
  let name: string;
  try {
    name = await launchSessionAsync(
      context.tmux,
      {
        cwd: demo.folder,
        cardId: demo.cardId,
        resume: null,
        claudeArgs: [],
        keepExitedPane: true,
        standIn: {
          command: [process.execPath, tourProgramPath, sessionId],
          environment: [`TRK_HOME=${context.home}`],
        },
      },
      context.env,
    );
  } catch (error) {
    if (error instanceof LaunchFailure) throw new HttpError(409, error.message);
    throw error;
  }
  const pane = await paneOfSessionAsync(context.tmux, name);
  recordSession(context.db, {
    id: sessionId,
    projectId: demo.projectId,
    tmuxTarget: name,
    tmuxSocket: context.tmux.socketPath,
    tmuxServerPid: pane?.serverPid ?? null,
    cardIdHint: demo.cardId,
    claudePid: pane?.pid ?? null,
    cwd: demo.folder,
    claudeArgs: [],
  });
  setSessionState(context.db, sessionId, 'idle');
  return created({ target: name, sessionId });
}

export function startTourSession(context: RouteContext, demo: TourDemo): Promise<RouteResult> {
  requireTmux(context.env);
  return context.launches.hold(`card:${String(demo.cardId)}`, async () => {
    const live = await liveTourSession(context, demo.cardId);
    if (live?.tmuxTarget != null) return ok({ target: live.tmuxTarget, sessionId: live.id });
    return await launchTourSession(context, demo);
  });
}

async function startTourDemo(context: RouteContext): Promise<RouteResult> {
  const demo = ensureTourDemo(context.db, tourFolderOf(context.home));
  await startTourSession(context, demo);
  return created(tourStateOf(context));
}

async function endTourSessions(context: RouteContext, cardId: number): Promise<void> {
  for (const session of sessionsOfCard(context.db, cardId)) {
    const { tmuxTarget, tmuxSocket } = session;
    if (tmuxTarget === null || tmuxSocket === null || !isBoardSessionName(tmuxTarget)) continue;
    await tmuxAt(context.env, tmuxSocket)
      .runAsync(['kill-session', '-t', exactTarget(tmuxTarget)])
      .catch(() => undefined);
  }
}

function isTourFolderOfBoard(folder: string, home: string): boolean {
  try {
    return realpathSync(tourFolderOf(home)) === folder;
  } catch {
    return false;
  }
}

async function removeDemo(context: RouteContext): Promise<RouteResult> {
  const demo = tourDemoOf(context.db);
  if (demo !== null) await endTourSessions(context, demo.cardId);
  const removed = removeTourDemo(context.db);
  if (removed !== null && isTourFolderOfBoard(removed.folder, context.home)) {
    rmSync(removed.folder, { recursive: true, force: true });
  }
  return ok(tourStateOf(context));
}

function dismissedOf(context: RouteContext): boolean {
  const dismissed = context.body['dismissed'];
  if (typeof dismissed !== 'boolean') throw new HttpError(400, 'dismissed must be true or false');
  return dismissed;
}

export const tourRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/tour$/,
    changesData: false,
    access: 'full-access',
    handle: (context) => ok(tourStateOf(context)),
  },
  {
    method: 'PUT',
    pattern: /^\/api\/tour\/welcome$/,
    changesData: true,
    access: 'full-access',
    handle: (context) => {
      setWelcomeDismissed(context.db, dismissedOf(context));
      return ok(tourStateOf(context));
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/tour\/demo$/,
    changesData: true,
    access: 'full-access',
    handle: startTourDemo,
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/tour\/demo$/,
    changesData: true,
    access: 'full-access',
    handle: removeDemo,
  },
];
