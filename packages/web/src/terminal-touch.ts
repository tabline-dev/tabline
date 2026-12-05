export const swipeThresholdPixels = 10;

export interface TouchSwipe {
  readonly start: (y: number) => void;
  readonly move: (y: number) => number | null;
  readonly end: () => boolean;
  readonly cancel: () => void;
}

export function createTouchSwipe(): TouchSwipe {
  let startY: number | null = null;
  let lastY = 0;
  let swiping = false;
  return {
    start: (y) => {
      startY = y;
      lastY = y;
      swiping = false;
    },
    move: (y) => {
      if (startY === null) return null;
      if (!swiping && Math.abs(y - startY) < swipeThresholdPixels) return null;
      swiping = true;
      const delta = lastY - y;
      lastY = y;
      return delta;
    },
    end: () => {
      const swiped = swiping;
      startY = null;
      swiping = false;
      return swiped;
    },
    cancel: () => {
      startY = null;
      swiping = false;
    },
  };
}
