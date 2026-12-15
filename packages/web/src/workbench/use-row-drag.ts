import type { ItemPlacement } from '@tracker/core/types';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { useEscapeCancelsDrag } from './use-escape-cancels-drag.ts';

const dragThresholdPixels = 4;

interface RowPress {
  readonly rowId: number;
  readonly fromIndex: number;
  readonly startX: number;
  readonly startY: number;
}

interface DraggedRow {
  readonly rowId: number;
  readonly fromIndex: number;
  readonly gap: number;
}

export interface RowDragOptions {
  readonly rows: readonly { readonly id: number }[];
  readonly rowSelector: string;
  readonly gapWithin?: (fromIndex: number, gap: number) => number;
  readonly onMove: (rowId: number, placement: ItemPlacement) => void;
}

export interface RowDrag {
  readonly draggedId: number | null;
  readonly markedGap: number | null;
  readonly press: (event: PointerEvent<HTMLElement>, rowId: number, index: number) => void;
  readonly rowHandlers: {
    readonly onPointerMove: (event: PointerEvent<HTMLElement>) => void;
    readonly onPointerUp: (event: PointerEvent<HTMLElement>) => void;
    readonly onPointerCancel: () => void;
    readonly onLostPointerCapture: () => void;
  };
}

function gapAt(list: Element | null, rowSelector: string, y: number): number {
  if (list === null) return 0;
  const rows = [...list.querySelectorAll(`:scope > ${rowSelector}`)];
  return rows.filter((row) => {
    const box = row.getBoundingClientRect();
    return box.top + box.height / 2 < y;
  }).length;
}

function movesRow(drag: DraggedRow | null): drag is DraggedRow {
  return drag !== null && drag.gap !== drag.fromIndex && drag.gap !== drag.fromIndex + 1;
}

function placementOf(drag: DraggedRow, rows: RowDragOptions['rows']): ItemPlacement | null {
  if (drag.gap < drag.fromIndex) {
    const target = rows[drag.gap];
    return target === undefined ? null : { before: target.id };
  }
  const target = rows[drag.gap - 1];
  return target === undefined ? null : { after: target.id };
}

export function useRowDrag({
  rows,
  rowSelector,
  gapWithin = (_fromIndex, gap) => gap,
  onMove,
}: RowDragOptions): RowDrag {
  const pressed = useRef<RowPress | null>(null);
  const [drag, setDrag] = useState<DraggedRow | null>(null);
  const endDrag = () => {
    pressed.current = null;
    setDrag(null);
  };
  useEscapeCancelsDrag(drag !== null, endDrag);
  useEffect(() => {
    const forgetPress = () => {
      pressed.current = null;
    };
    window.addEventListener('pointerup', forgetPress);
    window.addEventListener('pointercancel', forgetPress);
    return () => {
      window.removeEventListener('pointerup', forgetPress);
      window.removeEventListener('pointercancel', forgetPress);
    };
  }, []);
  const dragAt = (event: PointerEvent<HTMLElement>): DraggedRow | null => {
    const press = pressed.current;
    if (press === null) return null;
    const moved = Math.hypot(event.clientX - press.startX, event.clientY - press.startY);
    if (drag === null && moved < dragThresholdPixels) return null;
    const gap = gapWithin(
      press.fromIndex,
      gapAt(event.currentTarget.parentElement, rowSelector, event.clientY),
    );
    if (drag?.gap === gap) return drag;
    return { rowId: press.rowId, fromIndex: press.fromIndex, gap };
  };
  return {
    draggedId: drag?.rowId ?? null,
    markedGap: movesRow(drag) ? drag.gap : null,
    press: (event, rowId, index) => {
      pressed.current = { rowId, fromIndex: index, startX: event.clientX, startY: event.clientY };
    },
    rowHandlers: {
      onPointerMove: (event) => {
        const nextDrag = dragAt(event);
        if (nextDrag === null || nextDrag === drag) return;
        if (drag === null) event.currentTarget.setPointerCapture(event.pointerId);
        setDrag(nextDrag);
      },
      onPointerUp: (event) => {
        const dropped = drag === null ? null : dragAt(event);
        endDrag();
        const placement = movesRow(dropped) ? placementOf(dropped, rows) : null;
        if (dropped !== null && placement !== null) onMove(dropped.rowId, placement);
      },
      onPointerCancel: endDrag,
      onLostPointerCapture: endDrag,
    },
  };
}
