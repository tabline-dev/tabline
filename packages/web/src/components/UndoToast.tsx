import { useEffect, useEffectEvent, useRef, useState } from 'react';

export const undoToastDuration = 6000;

export interface UndoToastProps {
  readonly message: string;
  readonly onUndo: () => void;
  readonly onDismiss: () => void;
  readonly onReturnFocus: () => void;
}

export function UndoToast({ message, onUndo, onDismiss, onReturnFocus }: UndoToastProps) {
  const root = useRef<HTMLDivElement>(null);
  const region = useRef<HTMLSpanElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const focusingOnAppear = useRef(false);
  const remaining = useRef(undoToastDuration);
  const [hovered, setHovered] = useState(false);
  const [focusedByUser, setFocusedByUser] = useState(false);
  const paused = hovered || focusedByUser;

  const close = (returnFocus: boolean) => {
    if (returnFocus) onReturnFocus();
    onDismiss();
  };
  const closeOnTime = useEffectEvent(() => {
    close(root.current?.contains(document.activeElement) === true);
  });
  const closeOnEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  });

  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const hover = () => {
      setHovered(true);
    };
    const leave = () => {
      setHovered(false);
    };
    const focusIn = () => {
      if (!focusingOnAppear.current) setFocusedByUser(true);
    };
    const focusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (!(next instanceof Node && element.contains(next))) setFocusedByUser(false);
    };
    element.addEventListener('mouseenter', hover);
    element.addEventListener('mouseleave', leave);
    element.addEventListener('focusin', focusIn);
    element.addEventListener('focusout', focusOut);
    element.addEventListener('keydown', closeOnEscape);
    return () => {
      element.removeEventListener('mouseenter', hover);
      element.removeEventListener('mouseleave', leave);
      element.removeEventListener('focusin', focusIn);
      element.removeEventListener('focusout', focusOut);
      element.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  useEffect(() => {
    if (region.current !== null) region.current.textContent = message;
  }, [message]);

  useEffect(() => {
    focusingOnAppear.current = true;
    undoButton.current?.focus();
    focusingOnAppear.current = false;
  }, []);

  useEffect(() => {
    if (paused) return;
    const startedAt = Date.now();
    const timer = setTimeout(closeOnTime, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - startedAt;
    };
  }, [paused]);

  return (
    <div ref={root} className="undo-toast">
      <span ref={region} role="status" />
      <button
        type="button"
        className="undo-toast-button undo-toast-keep"
        aria-label="Keep deleted"
        title="Keep deleted"
        onClick={() => {
          close(true);
        }}
      >
        ✓
      </button>
      <button
        ref={undoButton}
        type="button"
        className="undo-toast-button undo-toast-undo"
        aria-label="Undo delete"
        title="Undo delete"
        onClick={() => {
          onUndo();
          close(true);
        }}
      >
        ✕
      </button>
    </div>
  );
}
