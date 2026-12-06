import type { DatabaseSync } from 'node:sqlite';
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

export type LaunchScope =
  | { readonly kind: 'card'; readonly cardId: number }
  | { readonly kind: 'session'; readonly sessionId: string };

export type DeviceLaunches = Map<number, Map<string, LaunchScope>>;

export const startFromNewSession = 'This device starts new sessions only from New session';

interface Excluded {
  readonly target: string | null;
  readonly sessionId: string | null;
}

function launchesOf(launches: DeviceLaunches, deviceId: number): Map<string, LaunchScope> {
  const known = launches.get(deviceId) ?? new Map<string, LaunchScope>();
  launches.set(deviceId, known);
  return known;
}

async function liveLaunchesOf(context: RouteContext, deviceId: number): Promise<Set<string>> {
  const remembered = launchesOf(context.deviceLaunches, deviceId);
  const live = await liveTargetsAsync(context.tmux);
  if (live === null) return new Set(remembered.keys());
  for (const target of remembered.keys()) {
    if (!live.targets.has(target)) remembered.delete(target);
  }
  return new Set(remembered.keys());
}

export function launchStillInReach(db: DatabaseSync, reach: Reach, scope: LaunchScope): boolean {
  if (reach.kind === 'everything') return true;
  if (scope.kind === 'session') return reach.sessionIds.has(scope.sessionId);
  return reach.cardIds.has(scope.cardId) && cardCreatedByDevice(db, scope.cardId, reach.deviceId);
}

export function launchedTargetInReach(
  db: DatabaseSync,
  launches: DeviceLaunches,
  reach: LimitedReach,
  target: string,
): boolean {
  const scope = launches.get(reach.deviceId)?.get(target);
  return scope !== undefined && launchStillInReach(db, reach, scope);
}

export function forgetLaunchesOutsideReach(
  db: DatabaseSync,
  launches: DeviceLaunches,
  deviceId: number,
  reach: Reach,
): void {
  const remembered = launches.get(deviceId);
  for (const [target, scope] of remembered ?? []) {
    if (!launchStillInReach(db, reach, scope)) remembered?.delete(target);
  }
}

async function runningSessionsOf(
  context: RouteContext,
  reach: LimitedReach,
  excluded: Excluded,
): Promise<number> {
  const launches = await liveLaunchesOf(context, reach.deviceId);
  const launchOfPane = new Map(
    (await listPanesAsync(context.tmux)).map((pane) => [pane.paneId, pane.sessionName]),
  );
  const excludedLaunch =
    excluded.target === null ? null : (launchOfPane.get(excluded.target) ?? excluded.target);
  if (excludedLaunch !== null) launches.delete(excludedLaunch);
  const unlaunched = liveSessionsOfDevice(context.db, reach.deviceId).filter((live) => {
    if (live.sessionId === excluded.sessionId) return false;
    const target = live.tmuxTarget;
    if (target === null) return true;
    const launch = launchOfPane.get(target) ?? target;
    if (launch === excludedLaunch) return false;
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
  scope: LaunchScope,
  launch: () => Promise<RouteResult>,
): Promise<RouteResult> {
  const result = await launch();
  const target = launchedTargetOf(result);
  const { deviceId } = context.reach;
  if (deviceId !== null && target !== null && result.status === 201) {
    launchesOf(context.deviceLaunches, deviceId).set(target, scope);
  }
  return result;
}

export function startWithinAllowance(
  context: RouteContext,
  cardId: number,
  folder: string,
  start: () => Promise<RouteResult>,
): Promise<RouteResult> {
  const { reach } = context;
  if (reach.kind === 'everything')
    return launchRemembered(context, { kind: 'card', cardId }, start);
  requireAllowedFolder(reach, folder);
  if (!cardCreatedByDevice(context.db, cardId, reach.deviceId)) {
    throw new HttpError(403, startFromNewSession, 'limited-device');
  }
  return context.launches.hold(`device:${String(reach.deviceId)}`, async () => {
    await requireRoomForSession(context, reach, {
      target: context.cardLaunches.get(cardId) ?? null,
      sessionId: null,
    });
    return await launchRemembered(context, { kind: 'card', cardId }, start);
  });
}

export function resumeWithinAllowance(
  context: RouteContext,
  sessionId: string,
  resume: () => Promise<RouteResult>,
): Promise<RouteResult> {
  const { reach } = context;
  if (reach.kind === 'everything')
    return launchRemembered(context, { kind: 'session', sessionId }, resume);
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
    return await launchRemembered(context, { kind: 'session', sessionId }, resume);
  });
}
