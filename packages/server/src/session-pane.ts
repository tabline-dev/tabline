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
  | { readonly kind: 'session-pane'; readonly tmux: Tmux; readonly paneId: string }
  | { readonly kind: 'no-pane' }
  | { readonly kind: 'other-program' };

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

function paneRunsSession(
  db: DatabaseSync,
  processes: ProcessTable,
  pane: Pane,
  session: Session,
): boolean {
  const claudePid = recordedClaudeOf(db, processes, session);
  if (claudePid !== null && paneHolding(processes, claudePid, [pane]) !== null) return true;
  return findSessionCopies(processes, [pane], session.id, null).some((copy) => copy.pane !== null);
}

export async function paneRunningSession(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  processes: ProcessTable,
  session: Session,
): Promise<PaneOfSession> {
  const live = await livePaneOfSession(env, session);
  const pane = live === null ? null : await paneAtAsync(live.tmux, live.target);
  if (live === null || pane === null) return { kind: 'no-pane' };
  if (!paneRunsSession(db, processes, pane, session)) return { kind: 'other-program' };
  return { kind: 'session-pane', tmux: live.tmux, paneId: pane.paneId };
}
