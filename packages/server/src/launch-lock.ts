export interface LaunchLock {
  readonly hold: <T>(key: string, work: () => Promise<T>) => Promise<T>;
}

export function createLaunchLock(): LaunchLock {
  const tails = new Map<string, Promise<unknown>>();
  return {
    hold: async (key, work) => {
      const previous = tails.get(key) ?? Promise.resolve();
      const turn = previous.catch(() => undefined).then(work);
      tails.set(key, turn);
      try {
        return await turn;
      } finally {
        if (tails.get(key) === turn) tails.delete(key);
      }
    },
  };
}
