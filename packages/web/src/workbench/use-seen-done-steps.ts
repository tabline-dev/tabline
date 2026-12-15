import { useCallback, useEffect, useRef } from 'react';
import { markDoneStepsSeen } from '../api/client.ts';

const gatherMs = 300;

export function useSeenDoneSteps(cardId: number): (itemId: number) => void {
  const gathered = useRef(new Set<number>());
  const timer = useRef<number | undefined>(undefined);
  const report = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const itemIds = [...gathered.current];
    gathered.current.clear();
    if (itemIds.length > 0) markDoneStepsSeen(cardId, itemIds).catch(() => undefined);
  }, [cardId]);
  useEffect(() => report, [report]);
  return useCallback(
    (itemId: number) => {
      gathered.current.add(itemId);
      timer.current ??= window.setTimeout(report, gatherMs);
    },
    [report],
  );
}
