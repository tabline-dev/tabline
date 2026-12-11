import { useEffect, useRef } from 'react';

export function useAwayEndsKeyboardMove(
  lifted: boolean,
  onPointerAway: () => void,
  onWindowBlur: () => void,
): void {
  const handlers = useRef({ onPointerAway, onWindowBlur });
  useEffect(() => {
    handlers.current = { onPointerAway, onWindowBlur };
  });
  useEffect(() => {
    if (!lifted) return;
    const pointerAway = () => {
      handlers.current.onPointerAway();
    };
    const windowBlur = () => {
      handlers.current.onWindowBlur();
    };
    document.addEventListener('pointerdown', pointerAway, true);
    window.addEventListener('blur', windowBlur);
    return () => {
      document.removeEventListener('pointerdown', pointerAway, true);
      window.removeEventListener('blur', windowBlur);
    };
  }, [lifted]);
}
