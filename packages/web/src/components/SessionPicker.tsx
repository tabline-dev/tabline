import type { MachineSession, Project, SessionSummary } from '@tracker/core/types';
import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { resumeMachineSession } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { timeSince } from '../time.ts';
import { fuzzyRank } from '../workbench/fuzzy.ts';
import { freshProgress, startNamedSession } from '../workbench/new-session.ts';
import { ensureCardOfSession, sessionsToAdd, sessionTitleOf } from '../workbench/session-list.ts';
import {
  ancestorKeysOf,
  buildSessionTree,
  collapsedByDefault,
  shownPathOf,
  type TreeLeafInput,
  treeKeyAction,
  visibleTreeRows,
} from '../workbench/session-tree.ts';
import { allSessionsSetting } from '../workbench/settings.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useMachineSessions } from '../workbench/use-machine-sessions.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { SessionTree, type SessionTreeEntry } from './SessionTree.tsx';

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

type PickerSession =
  | { readonly kind: 'live'; readonly summary: SessionSummary }
  | { readonly kind: 'history'; readonly machine: MachineSession };

interface PickerLeaf extends SessionTreeEntry {
  readonly session: PickerSession;
}

function liveLeaf(summary: SessionSummary, pending: boolean): TreeLeafInput<PickerLeaf> {
  return {
    key: summary.session.id,
    folder: summary.projectPath,
    item: {
      session: { kind: 'live', summary },
      title: sessionTitleOf(summary),
      lastActivityAt: summary.session.lastActivityAt,
      paused: summary.session.state === 'paused',
      running: true,
      busy: summary.session.cardId === null && pending,
    },
  };
}

function historyLeaf(machine: MachineSession, pending: boolean): TreeLeafInput<PickerLeaf> {
  return {
    key: machine.id,
    folder: machine.cwd,
    item: {
      session: { kind: 'history', machine },
      title: machine.title,
      lastActivityAt: machine.lastActivityAt,
      paused: false,
      running: false,
      busy: pending,
    },
  };
}

function newestFirst(left: TreeLeafInput<PickerLeaf>, right: TreeLeafInput<PickerLeaf>): number {
  return right.item.lastActivityAt.localeCompare(left.item.lastActivityAt);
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
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const [expandedByHand, setExpandedByHand] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(),
  );
  const [openedAt] = useState(Date.now);
  const allSessions = useStoredSetting(allSessionsSetting);
  const machine = useMachineSessions(allSessions);
  const { error, pending, perform } = useAction();
  const { attachField, dialogProps } = useModalPicker(onClose);
  const treeId = useId();
  const liveCandidates = sessionsToAdd(sessions ?? [], openCardIds);
  const liveIds = new Set(liveCandidates.map((summary) => summary.session.id));
  const leaves = [
    ...liveCandidates.map((summary) => liveLeaf(summary, pending)),
    ...(allSessions ? (machine.list?.machine ?? []) : [])
      .filter((entry) => !liveIds.has(entry.id))
      .map((entry) => historyLeaf(entry, pending)),
  ].sort(newestFirst);
  const search = query.trim();
  const home = allSessions ? (machine.list?.home ?? null) : null;
  const matching = new Set(
    fuzzyRank(search, leaves, (leaf) => `${leaf.item.title} ${shownPathOf(leaf.folder, home)}`),
  );
  const shown = search === '' ? leaves : leaves.filter((leaf) => matching.has(leaf));
  const tree = buildSessionTree(shown, home);
  const highlightPath = new Set(
    highlightedSessionId === null ? [] : ancestorKeysOf(tree, highlightedSessionId),
  );
  const startsCollapsed = search === '' && collapsedByDefault(leaves.length);
  const rows = visibleTreeRows(
    tree,
    (key) => expandedByHand.get(key) ?? (highlightPath.has(key) || !startsCollapsed),
  );
  const indexOfKey = (key: string | null) =>
    key === null ? -1 : rows.findIndex((row) => row.node.key === key);
  const firstSessionIndex = rows.findIndex((row) => row.node.kind === 'session');
  const fallbackIndex = [indexOfKey(highlightedSessionId), firstSessionIndex, 0].find(
    (index) => index !== -1,
  );
  const chosenIndex = indexOfKey(chosenKey);
  const activeIndex =
    rows.length === 0 ? -1 : chosenIndex === -1 ? (fallbackIndex ?? 0) : chosenIndex;
  const rowId = (index: number) => `${treeId}-row-${String(index)}`;

  useEffect(() => {
    if (activeIndex === -1) return;
    const row = document.getElementById(`${treeId}-row-${String(activeIndex)}`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, treeId]);

  const setExpanded = (key: string, expanded: boolean) => {
    setExpandedByHand((previous) => new Map(previous).set(key, expanded));
  };

  const choose = (session: PickerSession) => {
    if (session.kind === 'live') {
      const { cardId } = session.summary.session;
      if (cardId !== null) {
        onOpenCard(cardId);
        return;
      }
      if (pending) return;
      perform(async () => {
        onOpenCard(await ensureCardOfSession(session.summary));
      });
      return;
    }
    if (pending) return;
    perform(async () => {
      onOpenCard((await resumeMachineSession(session.machine.id)).cardId);
    });
  };

  const pick = (index: number) => {
    const row = rows[index];
    if (row === undefined) return;
    if (row.node.kind === 'session') choose(row.node.item.session);
    else setExpanded(row.node.key, row.expanded !== true);
  };

  const followKey = (event: KeyboardEvent<HTMLElement>, arrowsAcross: boolean) => {
    if (!arrowsAcross && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
    const action = treeKeyAction(rows, activeIndex, event.key);
    if (action === null) return;
    event.preventDefault();
    if (action.kind === 'move') setChosenKey(rows[action.index]?.node.key ?? null);
    else if (action.kind === 'expand') setExpanded(action.key, true);
    else if (action.kind === 'collapse') setExpanded(action.key, false);
    else pick(action.index);
  };

  const followFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Home' || event.key === 'End') return;
    followKey(event, query === '');
  };

  const machineFailure = allSessions ? machine.failure : null;
  const readingMachine = allSessions && machine.list === null && machineFailure === null;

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
            aria-haspopup="tree"
            aria-controls={treeId}
            aria-autocomplete="list"
            aria-activedescendant={activeIndex === -1 ? undefined : rowId(activeIndex)}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setChosenKey(null);
              setExpandedByHand(new Map());
            }}
            onKeyDown={followFieldKey}
          />
          <label className="picker-check">
            <input
              type="checkbox"
              checked={allSessions}
              onChange={(event) => {
                allSessionsSetting.write(event.target.checked);
              }}
            />
            All sessions on this machine
          </label>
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
          {machineFailure !== null && (
            <p role="alert" className="picker-error error">
              {`Could not read the sessions on this machine: ${machineFailure}`}
            </p>
          )}
          {sessions === null && failure === null && <p className="picker-note">Loading…</p>}
          {readingMachine && <p className="picker-note">Reading the sessions on this machine…</p>}
          {sessions !== null && !allSessions && liveCandidates.length === 0 && (
            <p className="picker-note">
              No other live sessions. Start one with <code>trk run</code> in a project, or open a
              card with <kbd>Ctrl+K</kbd>.
            </p>
          )}
          {sessions !== null && machine.list !== null && allSessions && leaves.length === 0 && (
            <p className="picker-note">No sessions recorded on this machine.</p>
          )}
          {leaves.length > 0 && rows.length === 0 && (
            <p className="picker-note">No matching sessions</p>
          )}
          <SessionTree
            id={treeId}
            rows={rows}
            activeIndex={activeIndex}
            rowId={rowId}
            timeOf={(iso) => timeSince(iso, openedAt)}
            onActivate={(index) => {
              setChosenKey(rows[index]?.node.key ?? null);
            }}
            onPick={pick}
            onKeyDown={(event) => {
              followKey(event, true);
            }}
          />
        </div>
      )}
    </dialog>
  );
}
