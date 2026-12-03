import { useCallback, useEffect, useRef, useState } from 'react';
import { getSessionProcess, type SessionProcessState } from '../api/client.ts';
import { usePageVisible } from './use-page-visible.ts';

export const sessionProcessPollMs = 2000;

interface Sighting {
  readonly sessionId: string;
  readonly state: SessionProcessState;
}

export interface WatchedSessionProcess {
  readonly state: SessionProcessState | null;
  readonly checkAgain: () => void;
}

export function useSessionProcess(sessionId: string | null): WatchedSessionProcess {
  const pageVisible = usePageVisible();
  const [sighting, setSighting] = useState<Sighting | null>(null);
  const checkNow = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (sessionId === null || !pageVisible) return;
    let current = true;
    const check = () => {
      getSessionProcess(sessionId)
        .then(({ state }) => {
          if (current) setSighting({ sessionId, state });
        })
        .catch(() => undefined);
    };
    checkNow.current = check;
    check();
    const timer = setInterval(check, sessionProcessPollMs);
    return () => {
      current = false;
      checkNow.current = null;
      clearInterval(timer);
    };
  }, [sessionId, pageVisible]);
  const checkAgain = useCallback(() => {
    checkNow.current?.();
  }, []);
  return { state: sighting?.sessionId === sessionId ? sighting.state : null, checkAgain };
}
