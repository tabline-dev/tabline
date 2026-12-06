import { useEffect, useRef, useState } from 'react';
import { messageOf } from '../api/use-action.ts';

export const statusRetryMs = 3000;

export function useRetriedLoad<T>(
  load: () => Promise<T>,
  onLoaded: (value: T) => void,
  retryMs = statusRetryMs,
): string | null {
  const [loadError, setLoadError] = useState<string | null>(null);
  const loaded = useRef(onLoaded);
  useEffect(() => {
    loaded.current = onLoaded;
  }, [onLoaded]);
  useEffect(() => {
    let active = true;
    let retry: number | undefined;
    const attempt = () => {
      load().then(
        (value) => {
          if (!active) return;
          setLoadError(null);
          loaded.current(value);
        },
        (error: unknown) => {
          if (!active) return;
          setLoadError(messageOf(error));
          retry = window.setTimeout(attempt, retryMs);
        },
      );
    };
    attempt();
    return () => {
      active = false;
      window.clearTimeout(retry);
    };
  }, [load, retryMs]);
  return loadError;
}
