import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { moveFocusWithin } from '../menu-focus.ts';

export interface PopupMenu {
  readonly open: boolean;
  readonly toggle: () => void;
  readonly closeAndRefocus: () => void;
  readonly root: RefObject<HTMLSpanElement | null>;
  readonly button: RefObject<HTMLButtonElement | null>;
  readonly menu: RefObject<HTMLDivElement | null>;
  readonly onMenuKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

export function usePopupMenu(): PopupMenu {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
    };
  }, [open]);
  const closeAndRefocus = () => {
    setOpen(false);
    button.current?.focus();
  };
  return {
    open,
    toggle: () => {
      setOpen(!open);
    },
    closeAndRefocus,
    root,
    button,
    menu,
    onMenuKeyDown: (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeAndRefocus();
        return;
      }
      if (menu.current !== null && moveFocusWithin(menu.current, event.key)) {
        event.preventDefault();
      }
    },
  };
}
