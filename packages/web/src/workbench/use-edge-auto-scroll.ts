import { type RefObject, useEffect, useMemo, useRef } from 'react';
import type { ScreenPoint } from './dashboard-order.ts';

const edgeZonePixels = 56;
const fastestStepPixels = 18;

interface VerticalBounds {
  readonly top: number;
  readonly bottom: number;
}

function scrollsVertically(element: HTMLElement): boolean {
  const { overflowY } = window.getComputedStyle(element);
  return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
}

function scrollerAbove(element: HTMLElement | null): HTMLElement {
  for (
    let ancestor = element?.parentElement ?? null;
    ancestor !== null;
    ancestor = ancestor.parentElement
  ) {
    if (scrollsVertically(ancestor)) return ancestor;
  }
  return document.documentElement;
}

function visibleBoundsOf(scroller: HTMLElement): VerticalBounds {
  if (scroller === document.documentElement) return { top: 0, bottom: window.innerHeight };
  const box = scroller.getBoundingClientRect();
  return { top: box.top, bottom: box.bottom };
}

export function edgeScrollStep(pointerY: number, bounds: VerticalBounds): number {
  const intoTopZone = bounds.top + edgeZonePixels - pointerY;
  if (intoTopZone > 0)
    return -Math.ceil(Math.min(intoTopZone / edgeZonePixels, 1) * fastestStepPixels);
  const intoBottomZone = pointerY - (bounds.bottom - edgeZonePixels);
  if (intoBottomZone > 0)
    return Math.ceil(Math.min(intoBottomZone / edgeZonePixels, 1) * fastestStepPixels);
  return 0;
}

export interface EdgeAutoScroll {
  readonly follow: (point: ScreenPoint) => void;
  readonly stop: () => void;
}

export function useEdgeAutoScroll(
  content: RefObject<HTMLElement | null>,
  onScrolled: (point: ScreenPoint) => void,
): EdgeAutoScroll {
  const notifyScrolled = useRef(onScrolled);
  useEffect(() => {
    notifyScrolled.current = onScrolled;
  });
  const autoScroll = useMemo(() => {
    const loop: { frame: number | null; pointer: ScreenPoint | null } = {
      frame: null,
      pointer: null,
    };
    const stepFor = (point: ScreenPoint) => {
      const scroller = scrollerAbove(content.current);
      return { scroller, step: edgeScrollStep(point.y, visibleBoundsOf(scroller)) };
    };
    const run = () => {
      loop.frame = null;
      if (loop.pointer === null) return;
      const { scroller, step } = stepFor(loop.pointer);
      if (step === 0) return;
      scroller.scrollTop += step;
      notifyScrolled.current(loop.pointer);
      loop.frame = window.requestAnimationFrame(run);
    };
    return {
      follow: (point: ScreenPoint) => {
        loop.pointer = point;
        if (loop.frame === null && stepFor(point).step !== 0)
          loop.frame = window.requestAnimationFrame(run);
      },
      stop: () => {
        if (loop.frame !== null) window.cancelAnimationFrame(loop.frame);
        loop.frame = null;
        loop.pointer = null;
      },
    };
  }, [content]);
  useEffect(() => autoScroll.stop, [autoScroll]);
  return autoScroll;
}
