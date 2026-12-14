import { type RefObject, useCallback, useEffect, useState } from 'react';

export interface SelectionClick {
  readonly range: boolean;
  readonly toggle: boolean;
}

export interface StepSelection {
  readonly selectedIds: readonly number[];
  readonly click: (itemId: number, how: SelectionClick) => void;
  readonly extend: (fromId: number, toId: number) => void;
  readonly clear: () => void;
}

interface SelectionState {
  readonly scope: string;
  readonly ids: ReadonlySet<number>;
  readonly anchorId: number | null;
}

const nothingSelected: ReadonlySet<number> = new Set();

function emptySelectionIn(scope: string): SelectionState {
  return { scope, ids: nothingSelected, anchorId: null };
}

export function idsBetween(orderedIds: readonly number[], fromId: number, toId: number): number[] {
  const from = orderedIds.indexOf(fromId);
  const to = orderedIds.indexOf(toId);
  if (from === -1 || to === -1) return [];
  return orderedIds.slice(Math.min(from, to), Math.max(from, to) + 1);
}

function toggledIn(ids: ReadonlySet<number>, itemId: number): ReadonlySet<number> {
  const next = new Set(ids);
  if (next.has(itemId)) next.delete(itemId);
  else next.add(itemId);
  return next;
}

export function useStepSelection(
  orderedIds: readonly number[],
  scope: string,
  enabled: boolean,
  regions: readonly RefObject<HTMLElement | null>[],
): StepSelection {
  const [state, setState] = useState<SelectionState>(() => emptySelectionIn(scope));
  if (state.scope !== scope) setState(emptySelectionIn(scope));
  const current = enabled && state.scope === scope ? state : emptySelectionIn(scope);
  const selectedIds = orderedIds.filter((id) => current.ids.has(id));
  const shownAnchorId =
    current.anchorId !== null && orderedIds.includes(current.anchorId) ? current.anchorId : null;
  const clear = useCallback(() => {
    setState((previous) => ({ ...previous, ids: nothingSelected }));
  }, []);
  const hasSelection = selectedIds.length > 0;
  useEffect(() => {
    if (!hasSelection) return;
    const clearOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') clear();
    };
    const clearOnPointerOutside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (regions.some((region) => region.current?.contains(target) === true)) return;
      clear();
    };
    document.addEventListener('keydown', clearOnEscape);
    document.addEventListener('pointerdown', clearOnPointerOutside);
    return () => {
      document.removeEventListener('keydown', clearOnEscape);
      document.removeEventListener('pointerdown', clearOnPointerOutside);
    };
  }, [hasSelection, regions, clear]);
  const click = (itemId: number, how: SelectionClick) => {
    if (!enabled) return;
    if (how.range) {
      const anchorId = shownAnchorId ?? itemId;
      setState({
        scope,
        ids: new Set(idsBetween(orderedIds, anchorId, itemId)),
        anchorId,
      });
      return;
    }
    if (how.toggle) {
      setState({ scope, ids: toggledIn(current.ids, itemId), anchorId: itemId });
      return;
    }
    setState({ scope, ids: nothingSelected, anchorId: itemId });
  };
  const extend = (fromId: number, toId: number) => {
    if (!enabled) return;
    const anchorId = hasSelection ? (shownAnchorId ?? fromId) : fromId;
    setState({
      scope,
      ids: new Set(idsBetween(orderedIds, anchorId, toId)),
      anchorId,
    });
  };
  return { selectedIds, click, extend, clear };
}
