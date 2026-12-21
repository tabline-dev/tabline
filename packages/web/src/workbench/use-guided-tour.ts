import type { DevicePermissions, TourState } from '@tracker/core/types';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getTour, startTourDemo } from '../api/client.ts';
import { messageOf } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import { offersWelcome, type TourNavigation } from './tour.ts';

type WelcomeState = 'undecided' | 'shown' | 'closed';

export interface RunningTour {
  readonly cardId: number;
  readonly spaceId: number;
}

export interface GuidedTourControl {
  readonly welcomeShown: boolean;
  readonly openWelcome: () => void;
  readonly closeWelcome: () => void;
  readonly takeTour: () => void;
  readonly running: RunningTour | null;
  readonly outOfTheWay: boolean;
  readonly endTour: () => void;
  readonly navigation: TourNavigation;
}

function noTour(): Promise<TourState | null> {
  return Promise.resolve(null);
}

export function useGuidedTour(
  permissions: DevicePermissions | null,
  moves: TourNavigation,
  onRefusal: (message: string) => void,
): GuidedTourControl {
  const fullAccess = permissions?.access === 'full';
  const tourLive = useLive<TourState | null>(
    fullAccess ? 'tour' : 'tour:not-offered',
    fullAccess ? getTour : noTour,
  );
  const tour = tourLive.status === 'ready' ? tourLive.value : null;
  const [welcome, setWelcome] = useState<WelcomeState>('undecided');
  if (welcome === 'undecided' && tour !== null && permissions !== null) {
    setWelcome(offersWelcome(tour, permissions) ? 'shown' : 'closed');
  }
  const [running, setRunning] = useState<RunningTour | null>(null);
  const [starting, setStarting] = useState(false);
  const latestMoves = useRef(moves);
  const latestRefusal = useRef(onRefusal);
  useLayoutEffect(() => {
    latestMoves.current = moves;
    latestRefusal.current = onRefusal;
  });
  const navigation = useMemo<TourNavigation>(
    () => ({
      openDemoCard: (cardId, pane) => {
        latestMoves.current.openDemoCard(cardId, pane);
      },
      showView: (view) => {
        latestMoves.current.showView(view);
      },
      showRemote: (category) => {
        latestMoves.current.showRemote(category);
      },
    }),
    [],
  );
  const takeTour = useCallback(() => {
    setWelcome('closed');
    setStarting(true);
    startTourDemo().then(
      ({ demo }) => {
        setStarting(false);
        if (demo !== null) setRunning(demo);
      },
      (error: unknown) => {
        setStarting(false);
        latestRefusal.current(messageOf(error));
      },
    );
  }, []);
  const endTour = useCallback(() => {
    setRunning(null);
  }, []);
  const openWelcome = useCallback(() => {
    setWelcome('shown');
  }, []);
  const closeWelcome = useCallback(() => {
    setWelcome('closed');
  }, []);
  return {
    welcomeShown: welcome === 'shown',
    openWelcome,
    closeWelcome,
    takeTour,
    running,
    outOfTheWay: welcome === 'closed' && !starting && running === null,
    endTour,
    navigation,
  };
}
