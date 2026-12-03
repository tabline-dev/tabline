import { useCallback, useEffect, useReducer, useState } from 'react';
import { readStored, writeStored } from './stored.ts';
import { parseStoredTabs, type TabsState, tabsReducer } from './tabs.ts';
import { hashAfterChange, hashOfView, type ViewName } from './view.ts';

const tabsKey = 'tracker.tabs';

export function cardIdFromHash(hash: string): number | null {
  const match = /^#card\/([1-9]\d*)$/.exec(hash);
  return match?.[1] === undefined ? null : Number(match[1]);
}

function initialTabs(): TabsState {
  const stored = parseStoredTabs(readStored(tabsKey));
  const addressed = cardIdFromHash(window.location.hash);
  return addressed === null ? stored : tabsReducer(stored, { type: 'open', cardId: addressed });
}

function mirrorIntoAddress(hash: string): void {
  const { pathname, search, hash: currentHash, href } = window.location;
  if (currentHash === hash && !href.endsWith('#')) return;
  window.history.replaceState(window.history.state, '', `${pathname}${search}${hash}`);
}

export interface Tabs {
  readonly tabs: TabsState;
  readonly hadStoredTabs: boolean;
  readonly openedByUser: ReadonlySet<number>;
  readonly openCard: (cardId: number) => void;
  readonly addCard: (cardId: number) => void;
  readonly closeCard: (cardId: number) => void;
  readonly moveCard: (cardId: number, toIndex: number) => void;
}

export function useTabs(view: ViewName = 'sessions'): Tabs {
  const [hadStoredTabs] = useState(() => readStored(tabsKey) !== null);
  const [tabs, dispatch] = useReducer(tabsReducer, undefined, initialTabs);
  useEffect(() => {
    writeStored(tabsKey, JSON.stringify(tabs));
  }, [tabs]);
  useEffect(() => {
    mirrorIntoAddress(hashOfView(view, tabs.active));
  }, [view, tabs.active]);
  useEffect(() => {
    const follow = (event: HashChangeEvent) => {
      const cardId = cardIdFromHash(hashAfterChange(event));
      if (cardId !== null) dispatch({ type: 'open', cardId });
    };
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
    };
  }, []);
  const [openedByUser, setOpenedByUser] = useState<ReadonlySet<number>>(() => new Set());
  const openCard = useCallback((cardId: number) => {
    setOpenedByUser((opened) => (opened.has(cardId) ? opened : new Set(opened).add(cardId)));
    dispatch({ type: 'open', cardId });
  }, []);
  const addCard = useCallback((cardId: number) => {
    dispatch({ type: 'add', cardId });
  }, []);
  const closeCard = useCallback((cardId: number) => {
    setOpenedByUser((opened) => {
      if (!opened.has(cardId)) return opened;
      const remaining = new Set(opened);
      remaining.delete(cardId);
      return remaining;
    });
    dispatch({ type: 'close', cardId });
  }, []);
  const moveCard = useCallback((cardId: number, toIndex: number) => {
    dispatch({ type: 'move', cardId, toIndex });
  }, []);
  return { tabs, hadStoredTabs, openedByUser, openCard, addCard, closeCard, moveCard };
}
