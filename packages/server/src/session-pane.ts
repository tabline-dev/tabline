import type { DatabaseSync } from 'node:sqlite';
import { pidSightedLaterByAnotherSession, type Session } from '@tracker/core';
import { isClaudeOfUser, type ProcessTable } from './claude-process.ts';
import { findSessionCopies, paneHolding } from './session-copies.ts';
import {
  isTmuxTarget,
  liveTargetsAsync,
  type Pane,
  paneAtAsync,
  type Tmux,
  tmuxAt,
} from './tmux.ts';

export interface LivePane {
  readonly tmux: Tmux;
  readonly target: string;
}

export type PaneOfSession =
  | {
      readonly kind: 'session-pane';
      readonly tmux: Tmux;
      readonly paneId: string;
      readonly claudePid: number;
    }
  | { readonly kind: 'no-pane' }
  | { readonly kind: 'other-program' }
  | { readonly kind: 'unverifiable'; readonly reason: string };

export async function liveTarget(
  tmux: Tmux,
  target: string,
  recordedServerPid: number | null,
): Promise<LivePane | null> {
  if (!isTmuxTarget(target)) return null;
  const live = await liveTargetsAsync(tmux);
  if (live === null || !live.targets.has(target)) return null;
  if (recordedServerPid !== null && recordedServerPid !== live.pid) return null;
  return { tmux, target };
}

export async function livePaneOfSession(
  env: NodeJS.ProcessEnv,
  session: Session,
): Promise<LivePane | null> {
  if (session.state === 'ended' || session.tmuxTarget === null || session.tmuxSocket === null) {
    return null;
  }
  return await liveTarget(
    tmuxAt(env, session.tmuxSocket),
    session.tmuxTarget,
    session.tmuxServerPid,
  );
}

function recordedClaudeOf(
  db: DatabaseSync,
  processes: ProcessTable,
  session: Session,
): number | null {
  const pid = session.claudePid;
  if (pid === null || pidSightedLaterByAnotherSession(db, session.id, pid)) return null;
  return isClaudeOfUser(processes, processes.read(pid)) ? pid : null;
}

function claudeHeldByPane(
  db: DatabaseSync,
  processes: ProcessTable,
  pane: Pane,
  session: Session,
): number | null {
  const claudePid = recordedClaudeOf(db, processes, session);
  if (claudePid !== null && paneHolding(processes, claudePid, [pane]) !== null) return claudePid;
  const copy = findSessionCopies(processes, [pane], session.id, null).find(
    (candidate) =>
      candidate.pane !== null && !pidSightedLaterByAnotherSession(db, session.id, candidate.pid),
  );
  return copy?.pid ?? null;
}

async function paneOfLiveSession(env: NodeJS.ProcessEnv, session: Session) {
  const live = await livePaneOfSession(env, session);
  const pane = live === null ? null : await paneAtAsync(live.tmux, live.target);
  return live === null || pane === null ? null : { tmux: live.tmux, pane };
}

export async function paneRunningSession(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  processes: ProcessTable,
  session: Session,
): Promise<PaneOfSession> {
  const found = await paneOfLiveSession(env, session);
  if (found === null) return { kind: 'no-pane' };
  const claudePid = claudeHeldByPane(db, processes, found.pane, session);
  if (claudePid === null) {
    const unavailable = processes.checksUnavailable?.() ?? null;
    return unavailable === null
      ? { kind: 'other-program' }
      : { kind: 'unverifiable', reason: unavailable };
  }
  return { kind: 'session-pane', tmux: found.tmux, paneId: found.pane.paneId, claudePid };
}

export type SessionProcessState = 'running' | 'stopped' | 'ended' | 'unknown';

export interface SessionProcess {
  readonly state: SessionProcessState;
  readonly claudePid: number | null;
}

function runsOutsideTmux(session: Session): boolean {
  return session.state !== 'ended' && (session.tmuxTarget === null || session.tmuxSocket === null);
}

export async function sessionProcessOf(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  processes: ProcessTable,
  session: Session,
): Promise<SessionProcess> {
  if (runsOutsideTmux(session)) return { state: 'unknown', claudePid: null };
  const found = await paneOfLiveSession(env, session);
  if (found === null) return { state: 'ended', claudePid: null };
  const claudePid = claudeHeldByPane(db, processes, found.pane, session);
  if (claudePid === null) return { state: 'unknown', claudePid: null };
  const stopped = processes.read(claudePid)?.stopped === true;
  return { state: stopped ? 'stopped' : 'running', claudePid };
}
