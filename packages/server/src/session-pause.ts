import type { DatabaseSync } from 'node:sqlite';
import {
  clearPause,
  getSession,
  pauseCheckOf,
  pauseSession,
  type Session,
  schemaIsNewer,
  usageLimitOf,
  usagePausesDue,
} from '@tracker/core';
import { sendPastDraft } from './claude-prompt.ts';
import { HttpError } from './http-json.ts';
import { ok, type RouteContext, type RouteResult } from './routes.ts';
import { refuseUnverifiable, type StepSender } from './send-steps.ts';
import { paneRunningSession } from './session-pane.ts';
import { sendKeyToPane } from './tmux.ts';

export const defaultResumeCheckMs = 30_000;

const resetMessage = 'The usage limit has reset. Continue where you left off.';
const continueMessage = 'Continue where you left off.';

export type Unreachable = 'no-pane' | 'other-program' | { readonly unverifiable: string };
type Resumption = 'resumed' | Unreachable;

async function clearPauseAndPaste(sender: StepSender, session: Session): Promise<Resumption> {
  const pane = await paneRunningSession(sender.db, sender.env, sender.processes, session);
  if (pane.kind === 'unverifiable') return { unverifiable: pane.reason };
  if (pane.kind !== 'session-pane') return pane.kind;
  const message = session.pauseReason === 'usage' ? resetMessage : continueMessage;
  clearPause(sender.db, session.id);
  try {
    await sendPastDraft(pane.tmux, pane.paneId, message);
  } catch (error) {
    if (session.pauseReason !== null) {
      pauseSession(sender.db, session.id, session.pauseReason, session.pausedUntil);
    }
    throw error;
  }
  return 'resumed';
}

function stillPaused(db: DatabaseSync, sessionId: string): Session | null {
  const session = getSession(db, sessionId);
  return session.state === 'paused' ? session : null;
}

function dueForUsageResume(db: DatabaseSync, sessionId: string, now: Date): Session | null {
  const session = stillPaused(db, sessionId);
  if (session === null || session.pauseReason !== 'usage' || session.pausedUntil === null) {
    return null;
  }
  return session.pausedUntil <= now.toISOString() ? session : null;
}

function describeUnreachable(outcome: Unreachable): string {
  if (outcome === 'no-pane') return 'the session has no live tmux pane';
  if (outcome === 'other-program') return 'the session pane runs another program';
  return `the board cannot check processes (${outcome.unverifiable})`;
}

export interface UsageResumeOptions {
  readonly intervalMs: number;
  readonly onChange: () => void;
  readonly logRefusal: (line: string) => void;
  readonly logFailure: (error: unknown) => void;
}

export function startResumingAfterUsageReset(
  sender: StepSender,
  options: UsageResumeOptions,
): () => void {
  const loggedRefusals = new Set<string>();
  let running = false;
  let stopped = false;
  const resumeOne = async (sessionId: string) => {
    const outcome = await sender.sends.hold(sessionId, async () => {
      const session = dueForUsageResume(sender.db, sessionId, new Date());
      if (session === null || stopped) return null;
      return await clearPauseAndPaste(sender, session);
    });
    if (outcome === null) return;
    if (outcome === 'resumed') {
      loggedRefusals.delete(sessionId);
      options.onChange();
      return;
    }
    if (!loggedRefusals.has(sessionId)) {
      options.logRefusal(
        `could not resume session ${sessionId} after the usage reset: ${describeUnreachable(outcome)}`,
      );
    }
    loggedRefusals.add(sessionId);
  };
  const check = async () => {
    if (running) return;
    running = true;
    try {
      if (schemaIsNewer(sender.db)) return;
      for (const session of usagePausesDue(sender.db, new Date())) {
        if (stopped) return;
        try {
          await resumeOne(session.id);
        } catch (error) {
          options.logFailure(error);
        }
      }
    } catch (error) {
      if (!stopped) options.logFailure(error);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void check(), options.intervalMs);
  timer.unref();
  void check();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

function senderOf(context: RouteContext): StepSender {
  const { db, env, processes, sends } = context;
  return { db, env, processes, sends };
}

export function refuseUnreachable(kind: Unreachable): never {
  if (typeof kind === 'object') refuseUnverifiable(kind.unverifiable);
  if (kind === 'other-program') {
    throw new HttpError(
      409,
      'The session pane runs another program, so the board left it alone',
      'pane-not-session',
    );
  }
  throw new HttpError(409, 'Start or open the session first', 'no-live-session');
}

export async function pauseSessionByHand(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  const sender = senderOf(context);
  return await sender.sends.hold(sessionId, async () => {
    const session = getSession(sender.db, sessionId);
    if (session.state === 'paused') return ok(session);
    const pane = await paneRunningSession(sender.db, sender.env, sender.processes, session);
    if (pane.kind === 'unverifiable') refuseUnverifiable(pane.reason);
    if (pane.kind !== 'session-pane') refuseUnreachable(pane.kind);
    await sendKeyToPane(pane.tmux, pane.paneId, 'Escape');
    return ok(pauseSession(sender.db, sessionId, 'manual', null));
  });
}

function refuseWhileUsageStillHigh(db: DatabaseSync, sessionId: string): void {
  const check = pauseCheckOf(db, sessionId);
  if (check === null || check.pauseReason !== 'usage') return;
  const limit = usageLimitOf(check, new Date());
  if (limit === null) return;
  throw new HttpError(
    409,
    `Usage is still at ${String(Math.floor(limit.usedPercent))}%, at or above the pause threshold of ${String(limit.pauseAtPercent)}%; raise or turn off the threshold first, or run tabline session resume --force`,
    'usage-still-high',
  );
}

export async function resumePausedSession(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  const sender = senderOf(context);
  return await sender.sends.hold(sessionId, async () => {
    const session = stillPaused(sender.db, sessionId);
    if (session === null) return ok(getSession(sender.db, sessionId));
    refuseWhileUsageStillHigh(sender.db, sessionId);
    const outcome = await clearPauseAndPaste(sender, session);
    if (outcome !== 'resumed') refuseUnreachable(outcome);
    return ok(getSession(sender.db, sessionId));
  });
}
