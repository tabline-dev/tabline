import { useEffect, useRef } from 'react';

export function useEscapeCancelsDrag(dragging: boolean, cancel: () => void): void {
  const cancelDrag = useRef(cancel);
  useEffect(() => {
    cancelDrag.current = cancel;
  });
  useEffect(() => {
    if (!dragging) return;
    const cancelOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancelDrag.current();
    };
    window.addEventListener('keydown', cancelOnEscape, true);
    return () => {
      window.removeEventListener('keydown', cancelOnEscape, true);
    };
  }, [dragging]);
}
