import type { BoardScreen } from '@tracker/core/types';
import { useEffect } from 'react';
import { reportScreen } from './client.ts';

export function screenOpened(screen: BoardScreen): void {
  reportScreen(screen).catch(() => undefined);
}

export function useScreenReport(screen: BoardScreen | null): void {
  useEffect(() => {
    if (screen !== null) screenOpened(screen);
  }, [screen]);
}

export function useCardReport(openCardId: number | null): void {
  useEffect(() => {
    if (openCardId !== null) screenOpened('card');
  }, [openCardId]);
}
