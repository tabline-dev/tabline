import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { getTour, removeTourDemo, saveWelcomeDismissed } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import {
  type TourLayout,
  type TourNavigation,
  type TourPlace,
  type TourSetUp,
  type TourStop,
  tourStopsFor,
} from '../workbench/tour.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import type { RemoteCategory } from '../workbench/view.ts';
import { ActivityIcon } from './ActivityIcon.tsx';
import { SheetGrip } from './SheetGrip.tsx';
import { type SpotlightStop, TourSpotlight } from './TourSpotlight.tsx';

interface WelcomeHook {
  readonly title: string;
  readonly text: string;
  readonly icon: ReactNode;
}

const welcomeHooks: readonly WelcomeHook[] = [
  {
    title: 'Many Claude sessions, a plan for each',
    text: 'Every session gets a card. Send it steps and watch them get checked off.',
    icon: (
      <ActivityIcon>
        <rect x="2.5" y="4" width="19" height="16" rx="2" />
        <path d="M6.5 9.5l3 2.5-3 2.5" />
        <path d="M12 15h5" />
      </ActivityIcon>
    ),
  },
  {
    title: 'Control your sessions from your phone',
    text: 'Remote Access opens this board on your phone, wherever you are.',
    icon: (
      <ActivityIcon>
        <rect x="8" y="9" width="8" height="12.5" rx="1.5" />
        <path d="M11 18.5h2" />
        <path d="M9 5.5a4.5 4.5 0 0 1 6 0" />
        <path d="M6.5 3a8 8 0 0 1 11 0" />
      </ActivityIcon>
    ),
  },
  {
    title: 'A Telegram bot for every session',
    text: 'Message a session from Telegram and hear when it needs you.',
    icon: (
      <ActivityIcon>
        <path d="M21 4 3 11.2l6.3 2.3L19 6.5l-7.6 8.4 6.6 5.1z" />
        <path d="M9.3 13.5v6l3-3.2" />
      </ActivityIcon>
    ),
  },
];

export interface WelcomeDialogProps {
  readonly onTakeTour: () => void;
  readonly onClose: () => void;
}

export function WelcomeDialog({ onTakeTour, onClose }: WelcomeDialogProps) {
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const titleId = useId();
  const notNow = () => {
    if (dontShowAgain) saveWelcomeDismissed(true).catch(() => undefined);
    onClose();
  };
  const { dialogProps } = useModalPicker(notNow);
  const takeTour = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    takeTour.current?.focus();
  }, []);
  return (
    <dialog {...dialogProps} className="picker welcome" aria-labelledby={titleId}>
      <SheetGrip onClose={notNow} />
      <div className="picker-body welcome-body">
        <h2 className="welcome-title" id={titleId}>
          Welcome to Tabline
        </h2>
        <p className="welcome-pitch">
          Run Claude Code sessions side by side, each with a card for its plan and notes. The tour
          shows you around on a demo space: no real Claude, no usage spent.
        </p>
        <ul className="welcome-hooks">
          {welcomeHooks.map((hook) => (
            <li key={hook.title} className="welcome-hook">
              <span className="welcome-hook-icon">{hook.icon}</span>
              <span className="welcome-hook-text">
                <span className="welcome-hook-title">{hook.title}</span>
                <span className="welcome-hook-detail">{hook.text}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="welcome-footer">
          <label className="welcome-dismiss">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(event) => {
                setDontShowAgain(event.target.checked);
              }}
            />
            Don’t show this again
          </label>
          <div className="welcome-buttons">
            <button type="button" onClick={notNow}>
              Not now
            </button>
            <button
              type="button"
              className="button-primary"
              ref={takeTour}
              onClick={() => {
                saveWelcomeDismissed(true).catch(() => undefined);
                onTakeTour();
              }}
            >
              Take the tour
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}

export interface RemoveDemoButtonProps {
  readonly onRemoved?: () => void;
  readonly onConfirmingChange?: (confirming: boolean) => void;
}

export function RemoveDemoButton({ onRemoved, onConfirmingChange }: RemoveDemoButtonProps) {
  const [confirming, setConfirming] = useState(false);
  const { error, pending, perform } = useAction();
  const confirm = (next: boolean) => {
    setConfirming(next);
    onConfirmingChange?.(next);
  };
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => {
          confirm(true);
        }}
      >
        Remove demo
      </button>
    );
  }
  return (
    <fieldset className="remove-demo">
      <legend className="remove-demo-question">
        Remove the Tour space with its card, session and folder?
      </legend>
      <span className="remove-demo-buttons">
        <button
          type="button"
          onClick={() => {
            confirm(false);
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          className="button-danger"
          disabled={pending}
          onClick={() => {
            perform(async () => {
              await removeTourDemo();
              onRemoved?.();
            });
          }}
        >
          Remove
        </button>
      </span>
      {error !== null && <span className="error">{error}</span>}
    </fieldset>
  );
}

export interface GuidedTourProps {
  readonly cardId: number;
  readonly layout: TourLayout;
  readonly navigation: TourNavigation;
  readonly onEnd: () => void;
  readonly targetWaitMs?: number;
}

const setUpCategories: Readonly<Record<TourSetUp, RemoteCategory>> = {
  'remote-access': 'access',
  telegram: 'telegram',
};

function isStartedOrDone(step: Element): boolean {
  return step.classList.contains('step-done') || step.querySelector('.step-check-started') !== null;
}

export function watchForStartedStep(): () => boolean {
  const stepsNow = () => [...document.querySelectorAll('[data-step-id]')];
  const waiting = new Set(
    stepsNow()
      .filter((step) => !isStartedOrDone(step))
      .map((step) => step.getAttribute('data-step-id')),
  );
  return () =>
    stepsNow().some(
      (step) => waiting.has(step.getAttribute('data-step-id')) && isStartedOrDone(step),
    );
}

function goTo(place: TourPlace, cardId: number, navigation: TourNavigation): void {
  switch (place.kind) {
    case 'demo-card':
      navigation.openDemoCard(cardId, place.pane);
      return;
    case 'view':
      navigation.showView(place.view);
      return;
    case 'remote':
      navigation.showRemote(place.category);
      return;
    case 'here':
      return;
  }
}

function TourClosing({ onEnd }: { readonly onEnd: () => void }) {
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  return (
    <div className="tour-actions tour-closing">
      <RemoveDemoButton onRemoved={onEnd} onConfirmingChange={setConfirmingRemoval} />
      {!confirmingRemoval && (
        <>
          <span className="tour-actions-gap" />
          <button type="button" className="button-primary" data-primary="true" onClick={onEnd}>
            Keep the demo
          </button>
        </>
      )}
    </div>
  );
}

export function GuidedTour({ cardId, layout, navigation, onEnd, targetWaitMs }: GuidedTourProps) {
  const stops = useMemo(() => {
    const spotlightOf = (stop: TourStop): SpotlightStop => {
      const { setUp } = stop;
      return {
        id: stop.id,
        title: stop.title,
        body: stop.body,
        target: stop.target,
        beside: stop.beside,
        ...(stop.interaction === 'sends-a-step' ? { watchForProgress: watchForStartedStep } : {}),
        ...(setUp === null
          ? {}
          : {
              action: {
                label: 'Set it up',
                run: () => {
                  onEnd();
                  navigation.showRemote(setUpCategories[setUp]);
                },
              },
            }),
        ...(stop.closing ? { closing: <TourClosing onEnd={onEnd} /> } : {}),
      };
    };
    return tourStopsFor(layout).map(spotlightOf);
  }, [layout, navigation, onEnd]);
  const places = useMemo(
    () => new Map(tourStopsFor(layout).map((stop) => [stop.id, stop.place])),
    [layout],
  );
  return (
    <TourSpotlight
      stops={stops}
      onEnter={(stop) => {
        const place = places.get(stop.id);
        if (place !== undefined) goTo(place, cardId, navigation);
      }}
      onSkip={onEnd}
      onFinish={onEnd}
      docked={layout === 'phone'}
      {...(targetWaitMs === undefined ? {} : { targetWaitMs })}
    />
  );
}

export interface TourSettingProps {
  readonly onTakeTour: () => void;
}

export function TourSetting({ onTakeTour }: TourSettingProps) {
  const tour = useLive('tour', getTour);
  const demoExists = tour.status === 'ready' && tour.value.demo !== null;
  return (
    <div className="tour-setting">
      <button type="button" onClick={onTakeTour}>
        Take the tour
      </button>
      {demoExists && <RemoveDemoButton />}
    </div>
  );
}
