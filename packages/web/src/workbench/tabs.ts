export interface TabsState {
  readonly open: readonly number[];
  readonly active: number | null;
}

export type TabsEvent =
  | { readonly type: 'open'; readonly cardId: number }
  | { readonly type: 'add'; readonly cardId: number }
  | { readonly type: 'close'; readonly cardId: number }
  | { readonly type: 'move'; readonly cardId: number; readonly toIndex: number };

export const emptyTabs: TabsState = { open: [], active: null };

export function tabsReducer(state: TabsState, event: TabsEvent): TabsState {
  switch (event.type) {
    case 'open':
      if (state.active === event.cardId) return state;
      return {
        open: state.open.includes(event.cardId) ? state.open : [...state.open, event.cardId],
        active: event.cardId,
      };
    case 'add':
      if (state.open.includes(event.cardId)) return state;
      return { open: [...state.open, event.cardId], active: state.active ?? event.cardId };
    case 'close': {
      const index = state.open.indexOf(event.cardId);
      if (index === -1) return state;
      const open = state.open.filter((cardId) => cardId !== event.cardId);
      if (state.active !== event.cardId) return { open, active: state.active };
      return { open, active: open[index] ?? open[index - 1] ?? null };
    }
    case 'move': {
      const fromIndex = state.open.indexOf(event.cardId);
      if (fromIndex === -1) return state;
      const toIndex = Math.min(Math.max(event.toIndex, 0), state.open.length - 1);
      if (toIndex === fromIndex) return state;
      const open = state.open.filter((cardId) => cardId !== event.cardId);
      open.splice(toIndex, 0, event.cardId);
      return { open, active: state.active };
    }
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

export function parseStoredTabs(raw: string | null): TabsState {
  if (raw === null) return emptyTabs;
  const parsed = parseJson(raw);
  if (typeof parsed !== 'object' || parsed === null) return emptyTabs;
  const { open: storedOpen, active: storedActive } = parsed as Record<string, unknown>;
  if (!Array.isArray(storedOpen)) return emptyTabs;
  const open = [...new Set(storedOpen.filter(isCardId))];
  const active =
    isCardId(storedActive) && open.includes(storedActive) ? storedActive : (open.at(-1) ?? null);
  return { open, active };
}
