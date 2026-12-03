import type { Project, SessionSummary } from '@tracker/core/types';
import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAction } from '../api/use-action.ts';
import { timeSince } from '../time.ts';
import { fuzzyRank } from '../workbench/fuzzy.ts';
import { freshProgress, startNamedSession } from '../workbench/new-session.ts';
import { ensureCardOfSession, sessionsToAdd, sessionTitleOf } from '../workbench/session-list.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { SessionIndicator } from './SessionIndicator.tsx';

export interface SessionPickerProps {
  readonly sessions: readonly SessionSummary[] | null;
  readonly openCardIds: readonly number[];
  readonly highlightedSessionId: string | null;
  readonly failure: string | null;
  readonly projects: readonly Project[] | null;
  readonly defaultFolder: string;
  readonly onOpenCard: (cardId: number) => void;
  readonly onClose: () => void;
}

interface NewSessionFormProps {
  readonly projects: readonly Project[] | null;
  readonly defaultFolder: string;
  readonly onStarted: (cardId: number) => void;
  readonly onBack: () => void;
}

function NewSessionForm({ projects, defaultFolder, onStarted, onBack }: NewSessionFormProps) {
  const [folder, setFolder] = useState(defaultFolder);
  const [name, setName] = useState('');
  const [missing, setMissing] = useState<string | null>(null);
  const launch = useAction();
  const starting = useRef(false);
  const progress = useRef(freshProgress());
  const suggestionsId = useId();
  const focusName = useCallback((element: HTMLInputElement | null) => {
    element?.focus();
  }, []);
  const start = () => {
    if (starting.current) return;
    const title = name.trim();
    const missingField =
      title === '' ? 'Name the session.' : folder.trim() === '' ? 'Choose a folder.' : null;
    setMissing(missingField);
    if (missingField !== null) return;
    starting.current = true;
    launch.perform(async () => {
      try {
        onStarted(await startNamedSession(folder, title, projects ?? [], progress.current));
      } finally {
        starting.current = false;
      }
    });
  };
  const problem = missing ?? launch.error;
  return (
    <form
      className="new-session"
      aria-label="New session"
      onSubmit={(event) => {
        event.preventDefault();
        start();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onBack();
      }}
    >
      <label className="new-session-field">
        <span>Folder</span>
        <input
          list={suggestionsId}
          value={folder}
          spellCheck={false}
          onChange={(event) => {
            setFolder(event.target.value);
            progress.current = freshProgress();
          }}
        />
      </label>
      <datalist id={suggestionsId}>
        {(projects ?? []).map((project) => (
          <option key={project.id} value={project.path} />
        ))}
      </datalist>
      <label className="new-session-field">
        <span>Session name</span>
        <input
          ref={focusName}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            progress.current = freshProgress();
          }}
        />
      </label>
      {problem !== null && (
        <p role="alert" className="picker-error error">
          {problem}
        </p>
      )}
      <div className="new-session-actions">
        <button type="button" onClick={onBack}>
          Back
        </button>
        <button type="submit" disabled={launch.pending}>
          Start
        </button>
      </div>
    </form>
  );
}

interface SessionRow {
  readonly summary: SessionSummary;
  readonly title: string;
}

export function SessionPicker({
  sessions,
  openCardIds,
  highlightedSessionId,
  failure,
  projects,
  defaultFolder,
  onOpenCard,
  onClose,
}: SessionPickerProps) {
  const [startingNew, setStartingNew] = useState(false);
  const [query, setQuery] = useState('');
  const [chosenIndex, setChosenIndex] = useState<number | null>(null);
  const [openedAt] = useState(Date.now);
  const { error, pending, perform } = useAction();
  const { attachField, dialogProps } = useModalPicker(onClose);
  const listId = useId();
  const candidates: readonly SessionRow[] = sessionsToAdd(sessions ?? [], openCardIds).map(
    (summary) => ({ summary, title: sessionTitleOf(summary) }),
  );
  const search = query.trim();
  const rows = fuzzyRank(search, candidates, (row) => `${row.title} ${row.summary.projectPath}`);
  const highlightedIndex = rows.findIndex((row) => row.summary.session.id === highlightedSessionId);
  const activeIndex =
    rows.length === 0
      ? -1
      : Math.min(chosenIndex ?? Math.max(highlightedIndex, 0), rows.length - 1);
  const optionId = (index: number) => `${listId}-option-${String(index)}`;

  useEffect(() => {
    if (activeIndex === -1) return;
    const option = document.getElementById(`${listId}-option-${String(activeIndex)}`);
    option?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, listId]);

  const choose = (row: SessionRow) => {
    const { cardId } = row.summary.session;
    if (cardId !== null) {
      onOpenCard(cardId);
      return;
    }
    if (pending) return;
    perform(async () => {
      onOpenCard(await ensureCardOfSession(row.summary));
    });
  };

  const moveActive = (event: KeyboardEvent<HTMLInputElement>) => {
    if (rows.length === 0) return;
    const offsets: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };
    const offset = offsets[event.key];
    if (offset !== undefined) {
      event.preventDefault();
      setChosenIndex((activeIndex + offset + rows.length) % rows.length);
      return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const row = rows[activeIndex];
    if (row !== undefined) choose(row);
  };

  return (
    <dialog {...dialogProps} className="picker" aria-label="Add a session">
      {startingNew ? (
        <div className="picker-body">
          <NewSessionForm
            projects={projects}
            defaultFolder={defaultFolder}
            onStarted={onOpenCard}
            onBack={() => {
              setStartingNew(false);
            }}
          />
        </div>
      ) : (
        <div className="picker-body">
          <button
            type="button"
            className="picker-new-session"
            onClick={() => {
              setStartingNew(true);
            }}
          >
            New session
          </button>
          <input
            ref={attachField}
            className="picker-input"
            role="combobox"
            aria-label="Find a session"
            placeholder="Find a session"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeIndex === -1 ? undefined : optionId(activeIndex)}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setChosenIndex(null);
            }}
            onKeyDown={moveActive}
          />
          {error !== null && (
            <p role="alert" className="picker-error error">
              {error}
            </p>
          )}
          {failure !== null && (
            <p role="alert" className="picker-error error">
              {`Could not load the sessions: ${failure}`}
            </p>
          )}
          {sessions === null && failure === null && <p className="picker-note">Loading…</p>}
          {sessions !== null && candidates.length === 0 && (
            <p className="picker-note">
              No other live sessions. Start one with <code>trk run</code> in a project, or open a
              card with <kbd>Ctrl+K</kbd>.
            </p>
          )}
          {candidates.length > 0 && rows.length === 0 && (
            <p className="picker-note">No matching sessions</p>
          )}
          <div className="picker-list" role="listbox" id={listId} aria-label="Sessions">
            {rows.map((row, index) => {
              const active = index === activeIndex;
              return (
                <div
                  key={row.summary.session.id}
                  id={optionId(index)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={active}
                  aria-disabled={row.summary.session.cardId === null && pending ? true : undefined}
                  className={active ? 'picker-row picker-row-active' : 'picker-row'}
                  onMouseDown={(event) => {
                    event.preventDefault();
                  }}
                  onMouseMove={() => {
                    if (!active) setChosenIndex(index);
                  }}
                  onClick={() => {
                    choose(row);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') choose(row);
                  }}
                >
                  {row.summary.session.state === 'paused' && <SessionIndicator group="paused" />}
                  <span className="picker-title">{row.title}</span>
                  {row.summary.session.state === 'paused' && (
                    <span className="visually-hidden">, paused</span>
                  )}
                  <span className="visually-hidden">,</span>{' '}
                  <span className="picker-aside picker-path" title={row.summary.projectPath}>
                    {row.summary.projectPath}
                  </span>
                  <span className="visually-hidden">,</span>{' '}
                  <span className="picker-aside picker-time">
                    {timeSince(row.summary.session.lastActivityAt, openedAt)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </dialog>
  );
}
