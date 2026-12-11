export interface KeyedLock {
  readonly hold: <T>(key: string, work: () => Promise<T>) => Promise<T>;
  readonly holdIfFree: <T>(key: string, work: () => Promise<T>) => Promise<T> | null;
}

export function createKeyedLock(): KeyedLock {
  const tails = new Map<string, Promise<unknown>>();
  const hold = async <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const previous = tails.get(key) ?? Promise.resolve();
    const turn = previous.catch(() => undefined).then(work);
    tails.set(key, turn);
    try {
      return await turn;
    } finally {
      if (tails.get(key) === turn) tails.delete(key);
    }
  };
  return {
    hold,
    holdIfFree: (key, work) => (tails.has(key) ? null : hold(key, work)),
  };
}
