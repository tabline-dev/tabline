import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  ensureTourDemo,
  getSession,
  isTourSession,
  isTracked,
  recordSession,
  recordTourStandIn,
  removeTourDemo,
  type Session,
  sessionsOfCard,
  setSessionState,
  setWelcomeDismissed,
  type TourDemo,
  tourDemoOf,
  tourStandInsOf,
  welcomeDismissed,
} from '@tracker/core';
import type { TourState } from '@tracker/core/types';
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
import { isTourStandInCommandLine, tourProgramPath } from './tour-program.ts';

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
    if (!isTourSession(context.db, session.id)) continue;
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
          environment: [`TABLINE_HOME=${context.home}`],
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
  recordTourStandIn(context.db, sessionId);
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

const demoLock = 'tour-demo';

function startTourDemo(context: RouteContext): Promise<RouteResult> {
  return context.launches.hold(demoLock, async () => {
    const demo = ensureTourDemo(context.db, tourFolderOf(context.home));
    await startTourSession(context, demo);
    return created(tourStateOf(context));
  });
}

function runsStandIn(context: RouteContext, pid: number): boolean {
  const entry = context.processes.read(pid);
  return entry !== null && isTourStandInCommandLine(entry.commandLine);
}

async function endStandIns(context: RouteContext): Promise<void> {
  for (const sessionId of tourStandInsOf(context.db)) {
    if (!isTracked(context.db, sessionId)) continue;
    const { tmuxTarget, tmuxSocket } = getSession(context.db, sessionId);
    if (tmuxTarget === null || tmuxSocket === null || !isBoardSessionName(tmuxTarget)) continue;
    const tmux = tmuxAt(context.env, tmuxSocket);
    const pane = await paneOfSessionAsync(tmux, tmuxTarget);
    if (pane !== null && !runsStandIn(context, pane.pid)) continue;
    await tmux.runAsync(['kill-session', '-t', exactTarget(tmuxTarget)]).catch(() => undefined);
  }
}

function isLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function isTourFolderOfBoard(folder: string, home: string): boolean {
  try {
    return realpathSync(tourFolderOf(home)) === folder;
  } catch {
    return false;
  }
}

function removeDemo(context: RouteContext): Promise<RouteResult> {
  return context.launches.hold(demoLock, () => removeHeldDemo(context));
}

async function removeHeldDemo(context: RouteContext): Promise<RouteResult> {
  const tourFolder = tourFolderOf(context.home);
  if (isLink(tourFolder)) {
    throw new HttpError(
      409,
      `${tourFolder} is a link to another folder, so the board will not delete it`,
    );
  }
  await endStandIns(context);
  const removed = removeTourDemo(context.db);
  if (removed !== null && isTourFolderOfBoard(removed.folder, context.home)) {
    rmSync(tourFolder, { recursive: true, force: true });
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
