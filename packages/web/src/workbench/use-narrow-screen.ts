import { useSyncExternalStore } from 'react';

const narrowScreenQuery = '(max-width: 899px)';

let narrowScreenList: MediaQueryList | null = null;

function narrowScreenMedia(): MediaQueryList | null {
  if (typeof window.matchMedia !== 'function') return null;
  narrowScreenList ??= window.matchMedia(narrowScreenQuery);
  return narrowScreenList;
}

function subscribe(onChange: () => void): () => void {
  const media = narrowScreenMedia();
  media?.addEventListener('change', onChange);
  return () => {
    media?.removeEventListener('change', onChange);
  };
}

function isNarrowScreen(): boolean {
  return narrowScreenMedia()?.matches ?? false;
}

export function useNarrowScreen(): boolean {
  return useSyncExternalStore(subscribe, isNarrowScreen);
}
