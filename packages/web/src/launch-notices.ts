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
