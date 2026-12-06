import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { readStored, writeStored } from './stored.ts';
import {
  everySpaceKey,
  parseStoredTabs,
  type ShownTabs,
  type SpaceKey,
  shownTabsOf,
  type TabsState,
  tabsReducer,
} from './tabs.ts';
import {
  hashAfterChange,
  hashOfView,
  replaceAddressHash,
  type ViewName,
  viewFromHash,
} from './view.ts';

const tabsKey = 'tracker.tabs';

export function cardIdFromHash(hash: string): number | null {
  const match = /^#card\/([1-9]\d*)$/.exec(hash);
  return match?.[1] === undefined ? null : Number(match[1]);
}

function initialTabs(spaceKey: SpaceKey): TabsState {
  const stored = parseStoredTabs(readStored(tabsKey));
  const addressed = cardIdFromHash(window.location.hash);
  return addressed === null
    ? stored
    : tabsReducer(stored, { type: 'open', cardId: addressed, spaceKey });
}

function everyTab(): boolean {
  return true;
}

export interface Tabs {
  readonly tabs: ShownTabs;
  readonly openCardIds: readonly number[];
  readonly hadStoredTabs: boolean;
  readonly openedByUser: ReadonlySet<number>;
  readonly openCard: (cardId: number, inSpace?: SpaceKey) => void;
  readonly addCard: (cardId: number) => void;
  readonly closeCard: (cardId: number) => void;
  readonly moveCard: (cardId: number, toIndex: number) => void;
  readonly keepSpaces: (spaceKeys: readonly SpaceKey[]) => void;
}

export interface TabsPlace {
  readonly spaceKey?: SpaceKey;
  readonly isShown?: (cardId: number) => boolean;
  readonly followsAddress?: boolean;
}

export function useTabs(view: ViewName = 'sessions', place: TabsPlace = {}): Tabs {
  const { spaceKey = everySpaceKey, isShown = everyTab, followsAddress = true } = place;
  const [hadStoredTabs] = useState(() => readStored(tabsKey) !== null);
  const [state, dispatch] = useReducer(tabsReducer, spaceKey, initialTabs);
  const tabs = useMemo(() => shownTabsOf(state, spaceKey, isShown), [state, spaceKey, isShown]);
  useEffect(() => {
    writeStored(tabsKey, JSON.stringify(state));
  }, [state]);
  const viewInAddress = useRef<ViewName | null>(null);
  useEffect(() => {
    const viewChanged = viewInAddress.current !== view;
    viewInAddress.current = view;
    const addressIsAhead = viewFromHash(window.location.hash) !== view;
    if (!viewChanged && addressIsAhead) return;
    replaceAddressHash(hashOfView(view, tabs.active, window.location.hash));
  }, [view, tabs.active]);
  const openAddressed = useEffectEvent((cardId: number) => {
    dispatch({ type: 'open', cardId, spaceKey });
  });
  useEffect(() => {
    if (!followsAddress) return undefined;
    const follow = (event: HashChangeEvent) => {
      const cardId = cardIdFromHash(hashAfterChange(event));
      if (cardId !== null) openAddressed(cardId);
    };
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('hashchange', follow);
    };
  }, [followsAddress]);
  const [openedByUser, setOpenedByUser] = useState<ReadonlySet<number>>(() => new Set());
  const openCard = useCallback(
    (cardId: number, inSpace: SpaceKey = spaceKey) => {
      setOpenedByUser((opened) => (opened.has(cardId) ? opened : new Set(opened).add(cardId)));
      dispatch({ type: 'open', cardId, spaceKey: inSpace });
    },
    [spaceKey],
  );
  const addCard = useCallback((cardId: number) => {
    dispatch({ type: 'add', cardId });
  }, []);
  const closeCard = useCallback(
    (cardId: number) => {
      setOpenedByUser((opened) => {
        if (!opened.has(cardId)) return opened;
        const remaining = new Set(opened);
        remaining.delete(cardId);
        return remaining;
      });
      dispatch({ type: 'close', cardId, spaceKey, shown: tabs.open });
    },
    [spaceKey, tabs.open],
  );
  const moveCard = useCallback(
    (cardId: number, toIndex: number) => {
      dispatch({ type: 'move', cardId, toIndex, spaceKey, shown: tabs.open });
    },
    [spaceKey, tabs.open],
  );
  const keepSpaces = useCallback((spaceKeys: readonly SpaceKey[]) => {
    dispatch({ type: 'keep-spaces', spaceKeys });
  }, []);
  return {
    tabs,
    openCardIds: state.open,
    hadStoredTabs,
    openedByUser,
    openCard,
    addCard,
    closeCard,
    moveCard,
    keepSpaces,
  };
}
