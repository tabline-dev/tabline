import { useCallback, useEffect, useRef, useState } from 'react';

export function cardIdFromHash(hash: string): number | null {
  const match = /^#card\/([1-9]\d*)$/.exec(hash);
  return match?.[1] === undefined ? null : Number(match[1]);
}

function focusReturnTarget(opener: Element | null, cardId: number): void {
  const candidates = [
    opener instanceof HTMLElement && opener !== document.body ? opener : null,
    document.querySelector<HTMLElement>(`[data-card-id="${String(cardId)}"]`),
  ];
  for (const candidate of candidates) {
    if (candidate?.isConnected !== true) continue;
    candidate.focus();
    if (document.activeElement === candidate) return;
  }
}

export function useOpenCard(): readonly [number | null, (cardId: number | null) => void] {
  const [cardId, setCardId] = useState(() => cardIdFromHash(window.location.hash));
  const shownCardId = useRef(cardId);
  const opener = useRef<Element | null>(null);
  const openedHere = useRef(false);
  const closingByGoingBack = useRef(false);
  const ownCardId = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    const previous = shownCardId.current;
    shownCardId.current = cardId;
    if (previous === null || cardId !== null) return;
    focusReturnTarget(opener.current, previous);
    opener.current = null;
    openedHere.current = false;
    closingByGoingBack.current = false;
  }, [cardId]);
  useEffect(() => {
    const follow = () => {
      const next = cardIdFromHash(window.location.hash);
      if (ownCardId.current !== next) {
        ownCardId.current = undefined;
        openedHere.current = false;
        closingByGoingBack.current = false;
      }
      setCardId(next);
    };
    window.addEventListener('hashchange', follow);
    window.addEventListener('popstate', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
      window.removeEventListener('popstate', follow);
    };
  }, []);
  const open = useCallback((next: number | null) => {
    const { pathname, search } = window.location;
    if (next !== null) {
      if (shownCardId.current === null) {
        opener.current = document.activeElement;
        openedHere.current = true;
        ownCardId.current = next;
        window.location.hash = `card/${String(next)}`;
      } else {
        window.history.replaceState(null, '', `${pathname}${search}#card/${String(next)}`);
        setCardId(next);
      }
      return;
    }
    if (closingByGoingBack.current) return;
    if (openedHere.current) {
      openedHere.current = false;
      closingByGoingBack.current = true;
      ownCardId.current = null;
      window.history.back();
      return;
    }
    window.history.replaceState(null, '', `${pathname}${search}`);
    setCardId(null);
  }, []);
  return [cardId, open];
}
