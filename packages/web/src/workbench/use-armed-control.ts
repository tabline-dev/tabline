import { useCallback, useEffect, useRef, useState } from 'react';

export const controlArmedForMs = 10_000;

export interface ArmedControl {
  readonly armed: boolean;
  readonly isArmed: () => boolean;
  readonly toggle: () => void;
  readonly release: () => void;
}

export function useArmedControl(): ArmedControl {
  const armedNow = useRef(false);
  const expiry = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [armed, setArmed] = useState(false);
  const release = useCallback(() => {
    if (expiry.current !== null) clearTimeout(expiry.current);
    expiry.current = null;
    armedNow.current = false;
    setArmed(false);
  }, []);
  const toggle = useCallback(() => {
    if (armedNow.current) {
      release();
      return;
    }
    armedNow.current = true;
    setArmed(true);
    expiry.current = setTimeout(release, controlArmedForMs);
  }, [release]);
  const isArmed = useCallback(() => armedNow.current, []);
  useEffect(
    () => () => {
      if (expiry.current !== null) clearTimeout(expiry.current);
    },
    [],
  );
  return { armed, isArmed, toggle, release };
}
