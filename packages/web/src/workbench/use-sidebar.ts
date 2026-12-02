import { useState } from 'react';
import { readStored, readStoredNumber, writeStored } from './stored.ts';
import { useNarrowScreen } from './use-narrow-screen.ts';

const sidebarKey = 'tracker.sidebar';
const sidebarWidthKey = 'tracker.sidebarWidth';

export const sidebarWidths = { min: 180, max: 480, initial: 300, step: 16 } as const;

export type SidebarPlacement = 'docked' | 'overlay' | 'hidden';

export interface SidebarState {
  readonly placement: SidebarPlacement;
  readonly narrow: boolean;
  readonly width: number;
  readonly toggle: () => void;
  readonly closeOverlay: () => void;
  readonly resize: (width: number) => void;
  readonly commitWidth: (width: number) => void;
}

function storedWidth(): number {
  return readStoredNumber(
    sidebarWidthKey,
    sidebarWidths.initial,
    sidebarWidths.min,
    sidebarWidths.max,
  );
}

export function useSidebar(): SidebarState {
  const narrow = useNarrowScreen();
  const [docked, setDocked] = useState(() => readStored(sidebarKey) !== 'hidden');
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [overlayForNarrow, setOverlayForNarrow] = useState(narrow);
  if (overlayForNarrow !== narrow) {
    setOverlayForNarrow(narrow);
    setOverlayOpen(false);
  }
  const [width, setWidth] = useState(storedWidth);
  const placement: SidebarPlacement = narrow
    ? overlayOpen
      ? 'overlay'
      : 'hidden'
    : docked
      ? 'docked'
      : 'hidden';
  return {
    placement,
    narrow,
    width,
    toggle: () => {
      if (narrow) {
        setOverlayOpen((open) => !open);
        return;
      }
      setDocked((shown) => !shown);
      writeStored(sidebarKey, docked ? 'hidden' : 'shown');
    },
    closeOverlay: () => {
      setOverlayOpen(false);
    },
    resize: (next) => {
      setWidth(Math.round(next));
    },
    commitWidth: (next) => {
      const rounded = Math.round(next);
      setWidth(rounded);
      writeStored(sidebarWidthKey, String(rounded));
    },
  };
}
