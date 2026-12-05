export type SpaceKey = string;

export const everySpaceKey: SpaceKey = 'all';

export function spaceKeyOf(spaceId: number | null): SpaceKey {
  return spaceId === null ? everySpaceKey : String(spaceId);
}

export interface TabsState {
  readonly open: readonly number[];
  readonly activeBySpace: Readonly<Record<SpaceKey, number>>;
}

export interface ShownTabs {
  readonly open: readonly number[];
  readonly active: number | null;
}

export type TabsEvent =
  | { readonly type: 'open'; readonly cardId: number; readonly spaceKey: SpaceKey }
  | { readonly type: 'add'; readonly cardId: number }
  | {
      readonly type: 'close';
      readonly cardId: number;
      readonly spaceKey: SpaceKey;
      readonly shown: readonly number[];
    }
  | {
      readonly type: 'move';
      readonly cardId: number;
      readonly toIndex: number;
      readonly spaceKey: SpaceKey;
      readonly shown: readonly number[];
    }
  | { readonly type: 'keep-spaces'; readonly spaceKeys: readonly SpaceKey[] };

export const emptyTabs: TabsState = { open: [], activeBySpace: {} };

function shownActiveOf(remembered: number | undefined, shown: readonly number[]): number | null {
  if (remembered !== undefined && shown.includes(remembered)) return remembered;
  return shown[0] ?? null;
}

export function shownTabsOf(
  state: TabsState,
  spaceKey: SpaceKey,
  isShown: (cardId: number) => boolean,
): ShownTabs {
  const open = state.open.filter(isShown);
  return { open, active: shownActiveOf(state.activeBySpace[spaceKey], open) };
}

function withoutCard(
  activeBySpace: Readonly<Record<SpaceKey, number>>,
  cardId: number,
): Record<SpaceKey, number> {
  return Object.fromEntries(
    Object.entries(activeBySpace).filter(([, remembered]) => remembered !== cardId),
  );
}

function closeTab(state: TabsState, event: Extract<TabsEvent, { type: 'close' }>): TabsState {
  if (!state.open.includes(event.cardId)) return state;
  const open = state.open.filter((cardId) => cardId !== event.cardId);
  const activeBySpace = withoutCard(state.activeBySpace, event.cardId);
  const shownActive = shownActiveOf(state.activeBySpace[event.spaceKey], event.shown);
  if (shownActive !== event.cardId) return { open, activeBySpace };
  const index = event.shown.indexOf(event.cardId);
  const shownLeft = event.shown.filter((cardId) => cardId !== event.cardId);
  const neighbour = shownLeft[index] ?? shownLeft[index - 1];
  if (neighbour !== undefined) activeBySpace[event.spaceKey] = neighbour;
  return { open, activeBySpace };
}

function insertionIndexOf(
  rest: readonly number[],
  shownBefore: number | undefined,
  shownAfter: number | undefined,
): number | null {
  if (shownBefore !== undefined) return rest.indexOf(shownBefore) + 1;
  if (shownAfter !== undefined) return rest.indexOf(shownAfter);
  return null;
}

function moveTab(state: TabsState, event: Extract<TabsEvent, { type: 'move' }>): TabsState {
  if (!state.open.includes(event.cardId)) return state;
  const others = event.shown.filter((cardId) => cardId !== event.cardId);
  const toIndex = Math.min(Math.max(event.toIndex, 0), others.length);
  if (event.shown.indexOf(event.cardId) === toIndex) return state;
  const rest = state.open.filter((cardId) => cardId !== event.cardId);
  const insertAt = insertionIndexOf(rest, others[toIndex - 1], others[toIndex]);
  if (insertAt === null) return state;
  const shownActive = shownActiveOf(state.activeBySpace[event.spaceKey], event.shown);
  return {
    open: [...rest.slice(0, insertAt), event.cardId, ...rest.slice(insertAt)],
    activeBySpace:
      shownActive === null
        ? state.activeBySpace
        : { ...state.activeBySpace, [event.spaceKey]: shownActive },
  };
}

function keepSpaces(state: TabsState, spaceKeys: readonly SpaceKey[]): TabsState {
  const kept = Object.entries(state.activeBySpace).filter(
    ([spaceKey]) => spaceKey === everySpaceKey || spaceKeys.includes(spaceKey),
  );
  if (kept.length === Object.keys(state.activeBySpace).length) return state;
  return { open: state.open, activeBySpace: Object.fromEntries(kept) };
}

export function tabsReducer(state: TabsState, event: TabsEvent): TabsState {
  switch (event.type) {
    case 'open':
      if (state.open.includes(event.cardId)) {
        if (state.activeBySpace[event.spaceKey] === event.cardId) return state;
        return {
          open: state.open,
          activeBySpace: { ...state.activeBySpace, [event.spaceKey]: event.cardId },
        };
      }
      return {
        open: [...state.open, event.cardId],
        activeBySpace: { ...state.activeBySpace, [event.spaceKey]: event.cardId },
      };
    case 'add':
      if (state.open.includes(event.cardId)) return state;
      return { open: [...state.open, event.cardId], activeBySpace: state.activeBySpace };
    case 'close':
      return closeTab(state, event);
    case 'move':
      return moveTab(state, event);
    case 'keep-spaces':
      return keepSpaces(state, event.spaceKeys);
  }
}

function isCardId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseActiveBySpace(
  stored: Record<string, unknown>,
  open: readonly number[],
): Record<SpaceKey, number> {
  const { activeBySpace, active } = stored;
  const entries = isRecord(activeBySpace)
    ? Object.entries(activeBySpace)
    : [[everySpaceKey, active] as const];
  return Object.fromEntries(
    entries.filter(
      (entry): entry is [string, number] => isCardId(entry[1]) && open.includes(entry[1]),
    ),
  );
}

export function parseStoredTabs(raw: string | null): TabsState {
  if (raw === null) return emptyTabs;
  const parsed = parseJson(raw);
  if (!isRecord(parsed)) return emptyTabs;
  if (!Array.isArray(parsed['open'])) return emptyTabs;
  const open = [...new Set(parsed['open'].filter(isCardId))];
  return { open, activeBySpace: parseActiveBySpace(parsed, open) };
}
