import { vi } from 'vitest';

const narrowWidthLimit = 900;
const widthListeners = new Set<() => void>();
const screen = { width: 1200 };

const mediaList = {
  get matches() {
    return screen.width < narrowWidthLimit;
  },
  addEventListener: (_type: string, listener: () => void) => {
    widthListeners.add(listener);
  },
  removeEventListener: (_type: string, listener: () => void) => {
    widthListeners.delete(listener);
  },
};

const matchMedia = () => mediaList;

export function emulateScreenWidth(width: number): void {
  screen.width = width;
  vi.stubGlobal('matchMedia', matchMedia);
  for (const listener of widthListeners) listener();
}
