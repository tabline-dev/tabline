import type { DatabaseSync } from 'node:sqlite';
import { endSessionsMissingFrom, tmuxSocketsInUse } from '@tracker/core';
import { liveTargets, tmuxAt } from './tmux.ts';

export function startReconciling(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  intervalMs: number,
  onChange: () => void,
  onFailure: (error: unknown) => void,
): () => void {
  const reconcile = () => {
    try {
      let changed = false;
      for (const socketPath of tmuxSocketsInUse(db)) {
        const live = liveTargets(tmuxAt(env, socketPath));
        if (live === null) continue;
        if (endSessionsMissingFrom(db, socketPath, live.pid, live.targets) > 0) changed = true;
      }
      if (changed) onChange();
    } catch (error) {
      onFailure(error);
    }
  };
  reconcile();
  const timer = setInterval(reconcile, intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
