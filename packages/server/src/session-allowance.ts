import {
  cardCreatedByDevice,
  getProject,
  getSession,
  liveSessionsOfDevice,
  sessionCreatedByDevice,
} from '@tracker/core';
import { HttpError } from './http-json.ts';
import {
  allowsFolder,
  type LimitedReach,
  type Reach,
  requireAllowedFolder,
  requireSeenSession,
} from './reach.ts';
import type { RouteContext, RouteResult } from './routes.ts';
import { listPanesAsync, liveTargetsAsync } from './tmux.ts';

export type DeviceLaunches = Map<number, Set<string>>;

export const startFromNewSession = 'This device starts new sessions only from New session';

interface Excluded {
  readonly target: string | null;
  readonly sessionId: string | null;
}

function launchesOf(context: RouteContext, deviceId: number): Set<string> {
  const known = context.deviceLaunches.get(deviceId) ?? new Set<string>();
  context.deviceLaunches.set(deviceId, known);
  return known;
}

async function liveLaunchesOf(context: RouteContext, deviceId: number): Promise<Set<string>> {
  const remembered = launchesOf(context, deviceId);
  const live = await liveTargetsAsync(context.tmux);
  if (live === null) return new Set(remembered);
  for (const target of remembered) {
    if (!live.targets.has(target)) remembered.delete(target);
  }
  return new Set(remembered);
}

async function runningSessionsOf(
  context: RouteContext,
  reach: LimitedReach,
  excluded: Excluded,
): Promise<number> {
  const launches = await liveLaunchesOf(context, reach.deviceId);
  if (excluded.target !== null) launches.delete(excluded.target);
  const launchOfPane = new Map(
    (await listPanesAsync(context.tmux)).map((pane) => [pane.paneId, pane.sessionName]),
  );
  const unlaunched = liveSessionsOfDevice(context.db, reach.deviceId).filter((live) => {
    if (live.sessionId === excluded.sessionId) return false;
    const target = live.tmuxTarget;
    if (target === null) return true;
    const launch = launchOfPane.get(target) ?? target;
    if (excluded.target !== null && launch === excluded.target) return false;
    return !launches.has(launch);
  });
  return launches.size + unlaunched.length;
}

async function requireRoomForSession(
  context: RouteContext,
  reach: LimitedReach,
  excluded: Excluded,
): Promise<void> {
  const limit = reach.permissions.sessionLimit;
  if (limit === null) return;
  if ((await runningSessionsOf(context, reach, excluded)) >= limit) {
    throw new HttpError(
      403,
      `This device may run at most ${String(limit)} ${limit === 1 ? 'session' : 'sessions'} at a time; end one first`,
      'session-limit',
    );
  }
}

function launchedTargetOf(result: RouteResult): string | null {
  const launched = result.body;
  if (typeof launched !== 'object' || launched === null || !('target' in launched)) return null;
  return typeof launched.target === 'string' ? launched.target : null;
}

async function launchRemembered(
  context: RouteContext,
  reach: Reach,
  launch: () => Promise<RouteResult>,
): Promise<RouteResult> {
  const result = await launch();
  const target = launchedTargetOf(result);
  if (reach.deviceId !== null && target !== null) launchesOf(context, reach.deviceId).add(target);
  return result;
}

export function startWithinAllowance(
  context: RouteContext,
  cardId: number,
  folder: string,
  start: () => Promise<RouteResult>,
): Promise<RouteResult> {
  const { reach } = context;
  if (reach.kind === 'everything') return launchRemembered(context, reach, start);
  requireAllowedFolder(reach, folder);
  if (!cardCreatedByDevice(context.db, cardId, reach.deviceId)) {
    throw new HttpError(403, startFromNewSession, 'limited-device');
  }
  return context.launches.hold(`device:${String(reach.deviceId)}`, async () => {
    await requireRoomForSession(context, reach, {
      target: context.cardLaunches.get(cardId) ?? null,
      sessionId: null,
    });
    return await launchRemembered(context, reach, start);
  });
}

export function resumeWithinAllowance(
  context: RouteContext,
  sessionId: string,
  resume: () => Promise<RouteResult>,
): Promise<RouteResult> {
  const { reach } = context;
  if (reach.kind === 'everything') return launchRemembered(context, reach, resume);
  requireSeenSession(reach, sessionId);
  const session = getSession(context.db, sessionId);
  const folder = session.cwd ?? getProject(context.db, session.projectId).path;
  if (
    sessionCreatedByDevice(context.db, sessionId, reach.deviceId) &&
    !allowsFolder(reach, folder)
  ) {
    requireAllowedFolder(reach, folder);
  }
  return context.launches.hold(`device:${String(reach.deviceId)}`, async () => {
    await requireRoomForSession(context, reach, { target: session.tmuxTarget, sessionId });
    return await launchRemembered(context, reach, resume);
  });
}
