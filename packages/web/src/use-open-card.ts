import { useCallback, useEffect, useState } from 'react';

export function cardIdFromHash(hash: string): number | null {
  const match = /^#card\/([1-9]\d*)$/.exec(hash);
  return match?.[1] === undefined ? null : Number(match[1]);
}

export function useOpenCard(): readonly [number | null, (cardId: number | null) => void] {
  const [cardId, setCardId] = useState(() => cardIdFromHash(window.location.hash));
  useEffect(() => {
    const follow = () => {
      setCardId(cardIdFromHash(window.location.hash));
    };
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
    };
  }, []);
  const open = useCallback((next: number | null) => {
    window.location.hash = next === null ? '' : `card/${String(next)}`;
  }, []);
  return [cardId, open];
}
