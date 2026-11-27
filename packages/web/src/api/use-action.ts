import { useCallback, useState } from 'react';

export interface Action {
  readonly error: string | null;
  readonly perform: (action: () => Promise<unknown>) => void;
  readonly performAndWait: (action: () => Promise<unknown>) => Promise<void>;
}

export function useAction(): Action {
  const [error, setError] = useState<string | null>(null);
  const performAndWait = useCallback(async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(messageOf(cause));
      throw cause;
    }
  }, []);
  const perform = useCallback(
    (action: () => Promise<unknown>) => {
      performAndWait(action).catch(() => undefined);
    },
    [performAndWait],
  );
  return { error, perform, performAndWait };
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
