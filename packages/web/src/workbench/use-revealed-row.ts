import { useEffect, useState } from 'react';

export interface RevealedRow {
  readonly revealedId: number | null;
  readonly reveal: (id: number) => void;
}

export function useRevealedRow(rowAttribute: string): RevealedRow {
  const [revealedId, setRevealedId] = useState<number | null>(null);
  useEffect(() => {
    if (revealedId === null) return;
    const hideOnTapElsewhere = (event: MouseEvent) => {
      const row =
        event.target instanceof Element ? event.target.closest(`[${rowAttribute}]`) : null;
      if (row?.getAttribute(rowAttribute) !== String(revealedId)) setRevealedId(null);
    };
    document.addEventListener('click', hideOnTapElsewhere, true);
    return () => {
      document.removeEventListener('click', hideOnTapElsewhere, true);
    };
  }, [revealedId, rowAttribute]);
  return { revealedId, reveal: setRevealedId };
}
