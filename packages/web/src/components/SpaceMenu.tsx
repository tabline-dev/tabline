import type { Space } from '@tracker/core/types';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { moveFocusWithin } from '../menu-focus.ts';
import { NewItemTab } from './NewItemTab.tsx';
import { SpaceForm } from './SpaceForm.tsx';

type MenuState = 'closed' | 'choosing' | 'adding';

export const allSpacesName = 'All spaces';

export interface SpaceMenuProps {
  readonly spaces: readonly Space[];
  readonly spaceId: number | null;
  readonly onChange: (spaceId: number | null) => void;
}

export function SpaceMenu({ spaces, spaceId, onChange }: SpaceMenuProps) {
  const [state, setState] = useState<MenuState>('closed');
  const root = useRef<HTMLDivElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const currentName = spaces.find((space) => space.id === spaceId)?.name ?? allSpacesName;
  useEffect(() => {
    if (state === 'choosing')
      menu.current?.querySelector<HTMLElement>('[role="menuitemradio"]')?.focus();
  }, [state]);
  useEffect(() => {
    if (state === 'closed') return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        setState('closed');
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
    };
  }, [state]);
  const closeAndRefocus = () => {
    setState('closed');
    toggleButton.current?.focus();
  };
  const choose = (next: number | null) => {
    onChange(next);
    closeAndRefocus();
  };
  const options: readonly { readonly id: number | null; readonly name: string }[] = [
    { id: null, name: allSpacesName },
    ...spaces,
  ];
  return (
    <div className="space-menu" ref={root}>
      <button
        ref={toggleButton}
        type="button"
        className="status-item"
        data-tour="space-switcher"
        aria-haspopup="menu"
        aria-expanded={state === 'choosing'}
        aria-label={`Space: ${currentName}`}
        onClick={() => {
          setState(state === 'closed' ? 'choosing' : 'closed');
        }}
      >
        {currentName}
      </button>
      {state === 'choosing' && (
        <div
          ref={menu}
          role="menu"
          aria-label="Spaces"
          className="space-menu-frame"
          tabIndex={-1}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node && root.current?.contains(next) === true)) {
              setState('closed');
            }
          }}
          onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              closeAndRefocus();
              return;
            }
            if (menu.current !== null && moveFocusWithin(menu.current, event.key)) {
              event.preventDefault();
            }
          }}
        >
          <NewItemTab
            label="New space"
            onChoose={() => {
              setState('adding');
            }}
          />
          <div className="space-menu-popup">
            {options.map((option) => (
              <button
                key={option.id ?? 'all'}
                type="button"
                role="menuitemradio"
                aria-checked={option.id === spaceId}
                tabIndex={-1}
                onClick={() => {
                  choose(option.id);
                }}
              >
                {option.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {state === 'adding' && (
        <SpaceForm
          className="space-menu-popup"
          onCreated={(space) => {
            choose(space.id);
          }}
          onCancel={closeAndRefocus}
        />
      )}
    </div>
  );
}
