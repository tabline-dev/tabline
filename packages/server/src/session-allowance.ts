import {
  cardCreatedByDevice,
  cardsWithoutSessionOfDevice,
  getSession,
  liveSessionCountOfDevice,
  sessionCreatedByDevice,
} from '@tracker/core';
import { HttpError } from './http-json.ts';
import { type Reach, requireAllowedFolder } from './reach.ts';
import type { RouteContext, RouteResult } from './routes.ts';
import { liveTargetsAsync } from './tmux.ts';

type LimitedReach = Extract<Reach, { kind: 'limited' }>;

export const startFromNewSession = 'This device starts new sessions only from New session';

async function pendingLaunchCount(
  context: RouteContext,
  reach: LimitedReach,
  exceptCardId: number | null,
): Promise<number> {
  const remembered = cardsWithoutSessionOfDevice(context.db, reach.deviceId)
    .filter((cardId) => cardId !== exceptCardId)
    .map((cardId) => context.cardLaunches.get(cardId))
    .filter((target) => target !== undefined);
  if (remembered.length === 0) return 0;
  const live = await liveTargetsAsync(context.tmux);
  return live === null
    ? remembered.length
    : remembered.filter((target) => live.targets.has(target)).length;
}

async function requireRoomForSession(
  context: RouteContext,
  reach: LimitedReach,
  exceptCardId: number | null,
): Promise<void> {
  const limit = reach.permissions.sessionLimit;
  if (limit === null) return;
  const running =
    liveSessionCountOfDevice(context.db, reach.deviceId) +
    (await pendingLaunchCount(context, reach, exceptCardId));
  if (running >= limit) {
    throw new HttpError(
      403,
      `This device may run at most ${String(limit)} ${limit === 1 ? 'session' : 'sessions'} at a time; end one first`,
      'session-limit',
    );
  }
}

export function startWithinAllowance(
  context: RouteContext,
  cardId: number,
  folder: string,
  start: () => Promise<RouteResult>,
): Promise<RouteResult> {
  const { reach } = context;
  if (reach.kind === 'everything') return start();
  requireAllowedFolder(reach, folder);
  if (!cardCreatedByDevice(context.db, cardId, reach.deviceId)) {
    throw new HttpError(403, startFromNewSession, 'limited-device');
  }
  return context.launches.hold(`device:${String(reach.deviceId)}`, async () => {
    await requireRoomForSession(context, reach, cardId);
    return await start();
  });
}

export function resumeWithinAllowance(
  context: RouteContext,
  sessionId: string,
  resume: () => Promise<RouteResult>,
): Promise<RouteResult> {
  const { reach } = context;
  if (
    reach.kind === 'everything' ||
    getSession(context.db, sessionId).state !== 'ended' ||
    !sessionCreatedByDevice(context.db, sessionId, reach.deviceId)
  ) {
    return resume();
  }
  return context.launches.hold(`device:${String(reach.deviceId)}`, async () => {
    await requireRoomForSession(context, reach, null);
    return await resume();
  });
}
