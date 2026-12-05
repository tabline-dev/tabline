import type { DatabaseSync } from 'node:sqlite';
import {
  endSessionsMissingFrom,
  schemaIsNewer,
  tmuxSocketsInUse,
  tmuxSocketsRecorded,
} from '@tracker/core';
import { closeLongDeadBoardSessions, liveTargetsAsync, tmuxAt } from './tmux.ts';

export const defaultDeadPaneGraceMs = 10 * 60_000;

export function startReconciling(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  intervalMs: number,
  onChange: () => void,
  onFailure: (error: unknown) => void,
  deadPaneGraceMs: number = defaultDeadPaneGraceMs,
): () => void {
  let running = false;
  let stopped = false;
  const firstSeenDead = new Map<string, number>();
  const reconcile = async () => {
    if (running) return;
    running = true;
    try {
      if (schemaIsNewer(db)) return;
      let changed = false;
      for (const socketPath of tmuxSocketsInUse(db)) {
        const live = await liveTargetsAsync(tmuxAt(env, socketPath));
        if (stopped) return;
        if (live === null) continue;
        if (endSessionsMissingFrom(db, socketPath, live.pid, live.targets) > 0) changed = true;
      }
      if (changed) onChange();
      for (const socketPath of tmuxSocketsRecorded(db)) {
        if (stopped) return;
        await closeLongDeadBoardSessions(
          tmuxAt(env, socketPath),
          deadPaneGraceMs,
          Date.now(),
          firstSeenDead,
        );
      }
    } catch (error) {
      if (!stopped) onFailure(error);
    } finally {
      running = false;
    }
  };
  void reconcile();
  const timer = setInterval(() => void reconcile(), intervalMs);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
