import { useSyncExternalStore } from 'react';

const narrowScreenQuery = '(max-width: 899px)';

function narrowScreenMedia(): MediaQueryList | null {
  return typeof window.matchMedia === 'function' ? window.matchMedia(narrowScreenQuery) : null;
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
