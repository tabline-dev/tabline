type LaunchNoticeListener = (notice: string) => void;

const listeners = new Set<LaunchNoticeListener>();

export function announceLaunchNotice(notice: string): void {
  for (const listener of listeners) listener(notice);
}

export function listenToLaunchNotices(listener: LaunchNoticeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

type RelaunchListener = (sessionId: string) => void;

const relaunchListeners = new Set<RelaunchListener>();

export function announceRelaunch(sessionId: string): void {
  for (const listener of relaunchListeners) listener(sessionId);
}

export function listenToRelaunches(listener: RelaunchListener): () => void {
  relaunchListeners.add(listener);
  return () => {
    relaunchListeners.delete(listener);
  };
}
