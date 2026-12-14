import type { PlanList } from '@tracker/core/types';
import { useEffect, useRef, useState } from 'react';
import { moveFocusWithin } from '../menu-focus.ts';

export interface MoveToListMenuProps {
  readonly buttonLabel: string;
  readonly menuLabel: string;
  readonly lists: readonly PlanList[];
  readonly onMove: (listId: number) => void;
}

export function MoveToListMenu({ buttonLabel, menuLabel, lists, onMove }: MoveToListMenuProps) {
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
  return (
    <span className="move-to-list" ref={root}>
      <button
        ref={button}
        type="button"
        className="move-to-list-button"
        aria-label={buttonLabel}
        title="Move to list"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        ⇄
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          aria-label={menuLabel}
          className="pane-menu-popup move-to-list-popup"
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              closeAndRefocus();
              return;
            }
            if (menu.current !== null && moveFocusWithin(menu.current, event.key)) {
              event.preventDefault();
            }
          }}
        >
          <span className="pane-menu-heading" aria-hidden="true">
            Move to list
          </span>
          {lists.map((list) => (
            <button
              key={list.id}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                closeAndRefocus();
                onMove(list.id);
              }}
            >
              {list.name}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
