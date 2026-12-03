import { useSyncExternalStore } from 'react';
import { getTerminalTheme, type SystemTerminalTheme } from '../api/client.ts';

const listeners = new Set<() => void>();
let known: SystemTerminalTheme | null = null;
let loading: Promise<void> | null = null;

async function loadSystemTerminalTheme(): Promise<void> {
  try {
    known = await getTerminalTheme();
  } catch {
    known = { source: 'none' };
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  loading ??= loadSystemTerminalTheme();
  return () => {
    listeners.delete(listener);
  };
}

export function useSystemTerminalTheme(): SystemTerminalTheme | null {
  return useSyncExternalStore(subscribe, () => known);
}
