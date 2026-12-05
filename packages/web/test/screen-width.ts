import { vi } from 'vitest';

const screen = { width: 1200, touch: false, reducedMotion: false };
const changeListeners = new Set<() => void>();

function matchesQuery(query: string): boolean {
  const widthLimit = /max-width:\s*(\d+)px/.exec(query);
  if (widthLimit !== null) return screen.width <= Number(widthLimit[1]);
  if (query.includes('pointer: coarse')) return screen.touch;
  if (query.includes('hover: none')) return screen.touch;
  if (query.includes('prefers-reduced-motion: reduce')) return screen.reducedMotion;
  return false;
}

function matchMedia(query: string) {
  return {
    media: query,
    get matches() {
      return matchesQuery(query);
    },
    addEventListener: (_type: string, listener: () => void) => {
      changeListeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      changeListeners.delete(listener);
    },
  };
}

function announceChange(): void {
  vi.stubGlobal('matchMedia', matchMedia);
  for (const listener of changeListeners) listener();
}

export function emulateScreenWidth(width: number): void {
  screen.width = width;
  announceChange();
}

export function emulateTouchScreen(touch: boolean): void {
  screen.touch = touch;
  announceChange();
}

export function emulateReducedMotion(reduced: boolean): void {
  screen.reducedMotion = reduced;
  announceChange();
}
