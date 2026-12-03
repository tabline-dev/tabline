import type { DatabaseSync } from 'node:sqlite';
import { endSessionsMissingFrom, schemaIsNewer, tmuxSocketsInUse } from '@tracker/core';
import { liveTargetsAsync, tmuxAt } from './tmux.ts';

export function startReconciling(
  db: DatabaseSync,
  env: NodeJS.ProcessEnv,
  intervalMs: number,
  onChange: () => void,
  onFailure: (error: unknown) => void,
): () => void {
  let running = false;
  let stopped = false;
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
