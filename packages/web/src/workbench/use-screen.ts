import { useSyncExternalStore } from 'react';

interface MediaStore {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly matches: () => boolean;
}

function mediaStoreOf(query: string): MediaStore {
  let list: MediaQueryList | null = null;
  const media = (): MediaQueryList | null => {
    if (typeof window.matchMedia !== 'function') return null;
    list ??= window.matchMedia(query);
    return list;
  };
  return {
    subscribe: (onChange) => {
      const watched = media();
      watched?.addEventListener('change', onChange);
      return () => {
        watched?.removeEventListener('change', onChange);
      };
    },
    matches: () => media()?.matches ?? false,
  };
}

const narrowScreen = mediaStoreOf('(max-width: 899px)');
const phoneScreen = mediaStoreOf('(max-width: 599px)');
const coarsePointer = mediaStoreOf('(pointer: coarse)');
const noHover = mediaStoreOf('(hover: none)');

export function useNarrowScreen(): boolean {
  return useSyncExternalStore(narrowScreen.subscribe, narrowScreen.matches);
}

export function usePhoneScreen(): boolean {
  return useSyncExternalStore(phoneScreen.subscribe, phoneScreen.matches);
}

export function useCoarsePointer(): boolean {
  return useSyncExternalStore(coarsePointer.subscribe, coarsePointer.matches);
}

export function useTouchLayout(): boolean {
  const coarse = useCoarsePointer();
  const hoverless = useSyncExternalStore(noHover.subscribe, noHover.matches);
  const phone = usePhoneScreen();
  return coarse || hoverless || phone;
}
