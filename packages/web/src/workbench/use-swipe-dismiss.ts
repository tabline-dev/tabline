import { type PointerEvent, useRef } from 'react';

const swipeDismissPixels = 48;

export interface SwipeDismissProps {
  readonly onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerUp: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerCancel: () => void;
}

export function useSwipeDismiss(onDismiss: () => void): SwipeDismissProps {
  const swipeStart = useRef<number | null>(null);
  return {
    onPointerDown: (event) => {
      swipeStart.current = event.clientY;
    },
    onPointerUp: (event) => {
      const start = swipeStart.current;
      swipeStart.current = null;
      if (start !== null && event.clientY - start >= swipeDismissPixels) onDismiss();
    },
    onPointerCancel: () => {
      swipeStart.current = null;
    },
  };
}
