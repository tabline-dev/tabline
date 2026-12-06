import { type PointerEvent, useEffect, useId, useRef } from 'react';
import { iconOfSessions } from '../workbench/session-icon.ts';
import { sessionDetailsOf } from '../workbench/session-switcher.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import type { EditorTab } from './EditorTabs.tsx';
import { SessionIcon } from './SessionIcon.tsx';
import { groupStateNames, SessionIndicator } from './SessionIndicator.tsx';
import { TabSessionSettings } from './TabSessionSettings.tsx';

const swipeDismissPixels = 48;

interface SwitcherRowProps {
  readonly tab: EditorTab;
  readonly active: boolean;
  readonly onSwitch: (cardId: number) => void;
  readonly onCloseTab: (cardId: number) => void;
  readonly onSessionRefusal: (message: string) => void;
}

function SwitcherRow({ tab, active, onSwitch, onCloseTab, onSessionRefusal }: SwitcherRowProps) {
  const detailsId = useId();
  const name = tab.title ?? `#${String(tab.cardId)}`;
  const label = tab.group === null ? name : `${name}, ${groupStateNames[tab.group]}`;
  const { summary } = tab;
  return (
    <li className={`session-switcher-row${active ? ' session-switcher-row-active' : ''}`}>
      <button
        type="button"
        className="session-switcher-entry"
        aria-label={label}
        aria-describedby={detailsId}
        aria-current={active ? 'true' : undefined}
        onClick={() => {
          onSwitch(tab.cardId);
        }}
      >
        <span className="session-switcher-line">
          <SessionIcon
            icon={
              summary === null
                ? null
                : iconOfSessions(summary.currentSession, summary.latestSession)
            }
          />
          <span className="session-switcher-title">{tab.title ?? '…'}</span>
          {tab.group !== null && <SessionIndicator group={tab.group} />}
        </span>
        <span id={detailsId} className="session-switcher-details">
          {sessionDetailsOf(tab)}
        </span>
      </button>
      {summary !== null && <TabSessionSettings summary={summary} onRefusal={onSessionRefusal} />}
      <button
        type="button"
        className="session-switcher-close"
        aria-label={`Close ${name}`}
        onClick={() => {
          onCloseTab(tab.cardId);
        }}
      >
        ×
      </button>
    </li>
  );
}

export interface SessionSwitcherProps {
  readonly tabs: readonly EditorTab[];
  readonly activeCardId: number | null;
  readonly onSwitch: (cardId: number) => void;
  readonly onCloseTab: (cardId: number) => void;
  readonly onOpenSessionPicker: () => void;
  readonly onOpenCardPicker: () => void;
  readonly onSessionRefusal: (message: string) => void;
  readonly onDismiss: () => void;
}

export function SessionSwitcher({
  tabs,
  activeCardId,
  onSwitch,
  onCloseTab,
  onOpenSessionPicker,
  onOpenCardPicker,
  onSessionRefusal,
  onDismiss,
}: SessionSwitcherProps) {
  const { dialogProps } = useModalPicker(onDismiss);
  const swipeStart = useRef<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
    (current ?? dialogProps.ref.current)?.focus();
  }, [dialogProps.ref]);
  const closeTab = (cardId: number) => {
    onCloseTab(cardId);
    dialogProps.ref.current?.focus();
  };
  const endSwipe = (event: PointerEvent<HTMLElement>) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (start !== null && event.clientY - start >= swipeDismissPixels) onDismiss();
  };
  return (
    <dialog {...dialogProps} className="session-switcher" aria-label="Sessions" tabIndex={-1}>
      <div className="session-switcher-sheet">
        <div
          className="session-switcher-grip"
          onPointerDown={(event) => {
            swipeStart.current = event.clientY;
          }}
          onPointerUp={endSwipe}
          onPointerCancel={() => {
            swipeStart.current = null;
          }}
        >
          <span className="session-switcher-handle" aria-hidden="true" />
          <span className="session-switcher-heading">Sessions</span>
        </div>
        {tabs.length > 0 && (
          <ul ref={list} className="session-switcher-list">
            {tabs.map((tab) => (
              <SwitcherRow
                key={tab.cardId}
                tab={tab}
                active={tab.cardId === activeCardId}
                onSwitch={onSwitch}
                onCloseTab={closeTab}
                onSessionRefusal={onSessionRefusal}
              />
            ))}
          </ul>
        )}
        <div className="session-switcher-actions">
          <button type="button" className="session-switcher-action" onClick={onOpenSessionPicker}>
            Open another session…
          </button>
          <button type="button" className="session-switcher-action" onClick={onOpenCardPicker}>
            Open a card…
          </button>
        </div>
      </div>
    </dialog>
  );
}
