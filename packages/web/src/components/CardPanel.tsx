import { type CardStatus, cardStatuses } from '@tracker/core/types';
import {
  type KeyboardEvent,
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  addItem,
  addNote,
  getCard,
  moveItem,
  startSession,
  updateCard,
  updateItem,
} from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import { terminalActionOf } from '../terminal-action.ts';
import { initialTerminalState, terminalReducer } from '../terminal-state.ts';
import { EditableText } from './EditableText.tsx';
import { LiveStatus } from './LiveStatus.tsx';
import { NotesFeed } from './NotesFeed.tsx';
import { PlanChecklist } from './PlanChecklist.tsx';
import { SessionControls } from './SessionControls.tsx';
import { SessionHistory } from './SessionHistory.tsx';

const TerminalView = lazy(() =>
  import('./TerminalView.tsx').then((module) => ({ default: module.TerminalView })),
);

type TabName = 'card' | 'terminal';

const tabNames: readonly TabName[] = ['card', 'terminal'];
const tabLabels: Readonly<Record<TabName, string>> = { card: 'Card', terminal: 'Terminal' };

function tabAfterKey(current: TabName, key: string): TabName | null {
  const index = tabNames.indexOf(current);
  switch (key) {
    case 'ArrowRight':
      return tabNames[(index + 1) % tabNames.length] ?? null;
    case 'ArrowLeft':
      return tabNames[(index - 1 + tabNames.length) % tabNames.length] ?? null;
    case 'Home':
      return tabNames[0] ?? null;
    case 'End':
      return tabNames[tabNames.length - 1] ?? null;
    default:
      return null;
  }
}

function ownsEscape(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.closest('input, textarea, select, [contenteditable="true"], .terminal') !== null;
}

const statusLabels: Readonly<Record<CardStatus, string>> = {
  backlog: 'Backlog',
  in_progress: 'In progress',
  done: 'Done',
};

export interface CardPanelProps {
  readonly cardId: number;
  readonly onClose: () => void;
}

export function CardPanel({ cardId, onClose }: CardPanelProps) {
  const view = useLive(`card:${String(cardId)}`, () => getCard(cardId));
  const { error, perform, performAndWait } = useAction();
  const launch = useAction();
  const [tab, setTab] = useState<TabName>('card');
  const [terminal, dispatchTerminal] = useReducer(terminalReducer, initialTerminalState);
  const tabButtons = useRef<Partial<Record<TabName, HTMLButtonElement | null>>>({});
  const idPrefix = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const headingFocused = useRef(false);
  const ready = view.status === 'ready';
  const closeOnEscape = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !ownsEscape(event.target)) onClose();
  });
  useEffect(() => {
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);
  useEffect(() => {
    if (ready && !headingFocused.current) {
      headingFocused.current = true;
      heading.current?.focus();
    }
  }, [ready]);
  const loadedSessions = view.status === 'ready' ? view.value.sessions : null;
  const action = useMemo(
    () => (loadedSessions === null ? null : terminalActionOf(loadedSessions)),
    [loadedSessions],
  );
  useEffect(() => {
    if (action !== null) dispatchTerminal({ type: 'action-changed', action });
  }, [action]);
  const close = (
    <button type="button" className="icon-button" aria-label="Close card" onClick={onClose}>
      ×
    </button>
  );
  if (view.status !== 'ready') {
    return (
      <aside className="panel">
        <header className="panel-header">{close}</header>
        <LiveStatus live={view} />
      </aside>
    );
  }
  const { card, project, items, notes, sessions } = view.value;
  return (
    <aside
      className={tab === 'terminal' ? 'panel panel-wide' : 'panel'}
      aria-label={`Card ${card.title}`}
    >
      <header className="panel-header">
        <span title={project.path}>{`${project.name} · #${String(card.id)}`}</span>
        {close}
      </header>
      <h2 className="panel-heading" tabIndex={-1} ref={heading} aria-label={card.title}>
        <EditableText
          className="panel-title"
          label="title"
          value={card.title}
          onSave={(title) => {
            perform(() => updateCard(cardId, { title }));
          }}
        />
      </h2>
      <div
        className="tabs"
        role="tablist"
        aria-label="Card sections"
        onKeyDown={(event: KeyboardEvent) => {
          const next = tabAfterKey(tab, event.key);
          if (next === null) return;
          event.preventDefault();
          setTab(next);
          tabButtons.current[next]?.focus();
        }}
      >
        {tabNames.map((name) => (
          <button
            key={name}
            ref={(element) => {
              tabButtons.current[name] = element;
            }}
            id={`${idPrefix}-tab-${name}`}
            type="button"
            role="tab"
            aria-selected={tab === name}
            aria-controls={`${idPrefix}-panel-${name}`}
            tabIndex={tab === name ? 0 : -1}
            className={tab === name ? 'tab tab-active' : 'tab'}
            onClick={() => {
              setTab(name);
            }}
          >
            {tabLabels[name]}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${idPrefix}-panel-terminal`}
        aria-labelledby={`${idPrefix}-tab-terminal`}
        hidden={tab !== 'terminal'}
      >
        {launch.error !== null && (
          <p role="alert" className="error">
            {launch.error}
          </p>
        )}
        <SessionControls
          action={terminalActionOf(sessions)}
          disabled={launch.pending || terminal.launching}
          onOpen={(sessionId) => {
            dispatchTerminal({ type: 'attach', source: { sessionId }, launched: false });
          }}
          onStart={(resume) => {
            launch.perform(async () => {
              const { target } = await startSession(cardId, resume);
              dispatchTerminal({ type: 'attach', source: { target }, launched: true });
            });
          }}
        />
        {terminal.source !== null && (
          <Suspense
            fallback={
              <p role="status" className="muted">
                Loading terminal…
              </p>
            }
          >
            <TerminalView
              key={`${String(terminal.attempt)}:${terminal.source.sessionId ?? terminal.source.target}`}
              source={terminal.source}
              focusOnMount={terminal.focusPending}
              onFocused={() => {
                dispatchTerminal({ type: 'focused' });
              }}
              onClosed={() => {
                dispatchTerminal({ type: 'closed' });
              }}
            />
          </Suspense>
        )}
      </div>
      <div
        role="tabpanel"
        id={`${idPrefix}-panel-card`}
        aria-labelledby={`${idPrefix}-tab-card`}
        hidden={tab !== 'card'}
      >
        {tab === 'card' && (
          <>
            <select
              aria-label="Status"
              value={card.status}
              onChange={(event) => {
                const status = cardStatuses.find((candidate) => candidate === event.target.value);
                if (status !== undefined) perform(() => updateCard(cardId, { status }));
              }}
            >
              {cardStatuses.map((status) => (
                <option key={status} value={status}>
                  {statusLabels[status]}
                </option>
              ))}
            </select>
            <EditableText
              multiline
              label="description"
              placeholder="Add a description"
              value={card.description}
              onSave={(description) => {
                perform(() => updateCard(cardId, { description }));
              }}
            />
            {error !== null && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <h3>Plan</h3>
            <PlanChecklist
              items={items}
              onToggle={(itemId, done) => {
                perform(() => updateItem(cardId, itemId, { done }));
              }}
              onAdd={(text) => performAndWait(() => addItem(cardId, text))}
              onRename={(itemId, text) => {
                perform(() => updateItem(cardId, itemId, { text }));
              }}
              onMove={(itemId, placement) => {
                perform(() => moveItem(cardId, itemId, placement));
              }}
            />
            <h3>Notes</h3>
            <NotesFeed
              notes={notes}
              onAdd={(body) => performAndWait(() => addNote(cardId, body))}
            />
            <h3>Sessions</h3>
            <SessionHistory sessions={sessions} />
          </>
        )}
      </div>
    </aside>
  );
}
