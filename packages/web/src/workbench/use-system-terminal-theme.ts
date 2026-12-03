import { useSyncExternalStore } from 'react';
import { getTerminalTheme, type SystemTerminalTheme } from '../api/client.ts';

export type SystemTerminalThemeState =
  | { readonly status: 'loading' }
  | { readonly status: 'failed' }
  | { readonly status: 'ready'; readonly theme: SystemTerminalTheme };

const retryDelayMs = 5000;
const listeners = new Set<() => void>();
let state: SystemTerminalThemeState = { status: 'loading' };
let loading: Promise<void> | null = null;

function announce(next: SystemTerminalThemeState): void {
  state = next;
  for (const listener of listeners) listener();
}

async function loadSystemTerminalTheme(): Promise<void> {
  try {
    announce({ status: 'ready', theme: await getTerminalTheme() });
  } catch {
    announce({ status: 'failed' });
    window.setTimeout(() => {
      loading = null;
      if (listeners.size > 0) startLoadingSystemTerminalTheme();
    }, retryDelayMs);
  }
}

export function startLoadingSystemTerminalTheme(): void {
  if (state.status === 'ready') return;
  loading ??= loadSystemTerminalTheme();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  startLoadingSystemTerminalTheme();
  return () => {
    listeners.delete(listener);
  };
}

export function useSystemTerminalTheme(): SystemTerminalThemeState {
  return useSyncExternalStore(subscribe, () => state);
}
