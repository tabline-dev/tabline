import { parseClaudeArguments } from '@tracker/core/claude-arguments';
import type {
  LaunchProfileView,
  MachineSession,
  Project,
  SessionSummary,
  Space,
} from '@tracker/core/types';
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { getLaunchProfiles, resumeMachineSession } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { launchCardSession } from '../workbench/card-launches.ts';
import {
  rememberClaudeArguments,
  rememberedClaudeArgumentsOf,
} from '../workbench/claude-arguments-memory.ts';
import {
  newSessionDefaultFolderOf,
  newSessionFoldersOf,
  useDevicePermissions,
} from '../workbench/device-access.ts';
import { fuzzyRank } from '../workbench/fuzzy.ts';
import { rememberedProfileIdOf, rememberProfileId } from '../workbench/launch-profiles.ts';
import { createSessionCard, freshProgress } from '../workbench/new-session.ts';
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
import { pathIsInSpace } from '../workbench/spaces.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useMachineSessions } from '../workbench/use-machine-sessions.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { useNarrowScreen } from '../workbench/use-screen.ts';
import { useBotsUnavailableReason } from '../workbench/use-telegram-readiness.ts';
import { FolderField } from './FolderPicker.tsx';
import { IconLabel, icons } from './IconLabel.tsx';
import { SessionTree, type SessionTreeEntry } from './SessionTree.tsx';
import { SheetBar } from './SheetBar.tsx';

export interface SessionPickerProps {
  readonly sessions: readonly SessionSummary[] | null;
  readonly openCardIds: readonly number[];
  readonly highlightedSessionId: string | null;
  readonly failure: string | null;
  readonly projects: readonly Project[] | null;
  readonly space: Space | null;
  readonly defaultFolder: string;
  readonly userHome: string | null;
  readonly onOpenCard: (cardId: number) => void;
  readonly onClose: () => void;
}

const noFolders: readonly string[] = [];

interface NewSessionFormProps {
  readonly projects: readonly Project[] | null;
  readonly space: Space | null;
  readonly defaultFolder: string;
  readonly onStarted: (cardId: number) => void;
  readonly onBack: () => void;
}

function folderSuggestionsOf(projects: readonly Project[] | null, space: Space | null): string[] {
  return space === null ? (projects ?? []).map((project) => project.path) : [...space.folders];
}

function NewSessionForm({
  projects,
  space,
  defaultFolder,
  onStarted,
  onBack,
}: NewSessionFormProps) {
  const permissions = useDevicePermissions();
  const [folder, setFolder] = useState(() => newSessionDefaultFolderOf(permissions, defaultFolder));
  const [name, setName] = useState('');
  const [argumentsText, setArgumentsText] = useState(() =>
    rememberedClaudeArgumentsOf(newSessionDefaultFolderOf(permissions, defaultFolder)),
  );
  const [argumentsTyped, setArgumentsTyped] = useState(false);
  const choosesProfiles = permissions?.access !== 'limited';
  const [profiles, setProfiles] = useState<readonly LaunchProfileView[]>([]);
  const [profileId, setProfileId] = useState(() =>
    rememberedProfileIdOf(newSessionDefaultFolderOf(permissions, defaultFolder)),
  );
  const [profileChosen, setProfileChosen] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);
  const launch = useAction();
  const starting = useRef(false);
  const progress = useRef(freshProgress());
  const argumentsHintId = useId();
  const botHintId = useId();
  const botsUnavailable = useBotsUnavailableReason(choosesProfiles);
  const [wantsBot, setWantsBot] = useState(true);
  const argumentsErrorId = useId();
  const argumentsField = useRef<HTMLInputElement>(null);
  const claudeArguments = parseClaudeArguments(argumentsText);
  const shownProfileId = profiles.some((profile) => profile.id === profileId) ? profileId : null;
  useEffect(() => {
    if (!choosesProfiles) return;
    let current = true;
    getLaunchProfiles()
      .then((list) => {
        if (current) setProfiles(list.profiles);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [choosesProfiles]);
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
    if (!claudeArguments.ok) {
      argumentsField.current?.focus();
      return;
    }
    const { args } = claudeArguments;
    starting.current = true;
    launch.perform(async () => {
      try {
        const cardId = await createSessionCard(folder, title, projects ?? [], progress.current);
        rememberClaudeArguments(folder, argumentsText);
        rememberProfileId(folder, shownProfileId);
        void launchCardSession(cardId, {
          claudeArgs: args,
          profileId: shownProfileId,
          telegramBot: wantsBot || botsUnavailable !== null,
        });
        onStarted(cardId);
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
      <div className="new-session-field">
        <span aria-hidden="true">
          <IconLabel icon={icons.folder}>Folder</IconLabel>
        </span>
        <FolderField
          label="Folder"
          path={folder}
          chosenElsewhere={noFolders}
          suggested={newSessionFoldersOf(permissions, folderSuggestionsOf(projects, space))}
          mustExist
          onChange={(path) => {
            setFolder(path);
            if (!argumentsTyped) setArgumentsText(rememberedClaudeArgumentsOf(path));
            if (!profileChosen) setProfileId(rememberedProfileIdOf(path));
            progress.current = freshProgress();
          }}
        />
      </div>
      {permissions?.access === 'limited' && permissions.allowedFolders.length > 0 && (
        <p className="picker-note new-session-allowed">
          {`This device starts sessions only in ${permissions.allowedFolders.join(', ')}.`}
        </p>
      )}
      {space !== null && folder.trim() !== '' && !pathIsInSpace(folder, space) && (
        <p className="picker-note new-session-outside">
          {`This folder is outside ${space.name}, so the session will not show in this space.`}
        </p>
      )}
      <label className="new-session-field">
        <span>
          <IconLabel icon={icons.tag}>Session name</IconLabel>
        </span>
        <input
          ref={focusName}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            progress.current = freshProgress();
          }}
        />
      </label>
      {profiles.length > 0 && (
        <label className="new-session-field">
          <span>
            <IconLabel icon={icons.profile}>Profile</IconLabel>
          </span>
          <select
            value={shownProfileId === null ? '' : String(shownProfileId)}
            onChange={(event) => {
              setProfileId(event.target.value === '' ? null : Number(event.target.value));
              setProfileChosen(true);
            }}
          >
            <option value="">Default (claude)</option>
            {profiles.map((profile) => (
              <option key={profile.id} value={String(profile.id)}>
                {profile.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="new-session-field">
        <span>
          <IconLabel icon={icons.terminal}>Claude arguments</IconLabel>
        </span>
        <input
          ref={argumentsField}
          className="new-session-arguments"
          value={argumentsText}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="--model opus --permission-mode plan"
          aria-invalid={!claudeArguments.ok}
          aria-describedby={
            claudeArguments.ok ? argumentsHintId : `${argumentsErrorId} ${argumentsHintId}`
          }
          onChange={(event) => {
            setArgumentsText(event.target.value);
            setArgumentsTyped(true);
          }}
        />
      </label>
      {!claudeArguments.ok && (
        <p id={argumentsErrorId} className="picker-error error">
          {claudeArguments.error}
        </p>
      )}
      <p id={argumentsHintId} className="picker-note new-session-hint">
        Optional flags for claude; quotes group words. Type the first prompt in the session itself.
      </p>
      <label className="new-session-check">
        <input
          type="checkbox"
          checked={wantsBot && botsUnavailable === null}
          disabled={botsUnavailable !== null}
          aria-describedby={botHintId}
          onChange={(event) => {
            setWantsBot(event.target.checked);
          }}
        />
        <IconLabel icon={icons.paperPlane}>Telegram bot</IconLabel>
      </label>
      <p id={botHintId} className="picker-note new-session-hint">
        {botsUnavailable ?? 'Connects a free bot to the session, or creates a new one.'}
      </p>
      {problem !== null && (
        <p role="alert" className="picker-error error">
          {problem}
        </p>
      )}
      {launch.pending && (
        <p className="picker-note new-session-busy">
          Closing this keeps the session starting in the background.
        </p>
      )}
      <div className="new-session-actions">
        <button type="button" className="icon-button" onClick={onBack}>
          <IconLabel icon={icons.back}>Back</IconLabel>
        </button>
        <button
          type="submit"
          className="icon-button"
          disabled={launch.pending}
          aria-busy={launch.pending}
        >
          <IconLabel icon={icons.play}>{launch.pending ? 'Starting…' : 'Start'}</IconLabel>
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

function liveLeaf(summary: SessionSummary): TreeLeafInput<PickerLeaf> {
  return {
    key: summary.session.id,
    folder: summary.session.cwd ?? summary.projectPath,
    item: {
      session: { kind: 'live', summary },
      title: sessionTitleOf(summary),
      icon: summary.session.icon,
      lastActivityAt: summary.session.lastActivityAt,
      group: summary.session.state === 'paused' ? 'paused' : null,
      running: true,
      makesCard: summary.session.cardId === null,
    },
  };
}

function historyLeaf(machine: MachineSession): TreeLeafInput<PickerLeaf> {
  return {
    key: machine.id,
    folder: machine.cwd,
    item: {
      session: { kind: 'history', machine },
      title: machine.title,
      icon: null,
      lastActivityAt: machine.lastActivityAt,
      group: null,
      running: false,
      makesCard: true,
    },
  };
}

function newestFirst(left: TreeLeafInput<PickerLeaf>, right: TreeLeafInput<PickerLeaf>): number {
  const leftAt = left.item.lastActivityAt;
  const rightAt = right.item.lastActivityAt;
  return leftAt === rightAt ? 0 : leftAt > rightAt ? -1 : 1;
}

const noHistory: readonly MachineSession[] = [];

export function SessionPicker({
  sessions,
  openCardIds,
  highlightedSessionId,
  failure,
  projects,
  space,
  defaultFolder,
  userHome,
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
  const permissions = useDevicePermissions();
  const limited = permissions?.access === 'limited';
  const startsSessions = permissions?.canCreateSessions !== false;
  const allSessions = useStoredSetting(allSessionsSetting) && !limited;
  const machine = useMachineSessions(allSessions, space?.id ?? null);
  const { error, pending, perform } = useAction();
  const { attachField, dialogProps } = useModalPicker(onClose);
  const closable = useNarrowScreen();
  const treeId = useId();
  const liveCandidates = useMemo(
    () => sessionsToAdd(sessions ?? [], openCardIds),
    [sessions, openCardIds],
  );
  const history = allSessions ? (machine.list?.machine ?? noHistory) : noHistory;
  const leaves = useMemo(() => {
    const liveIds = new Set(liveCandidates.map((summary) => summary.session.id));
    return [
      ...liveCandidates.map(liveLeaf),
      ...history.filter((entry) => !liveIds.has(entry.id)).map(historyLeaf),
    ].sort(newestFirst);
  }, [liveCandidates, history]);
  const search = query.trim();
  const home = userHome ?? (allSessions ? (machine.list?.home ?? null) : null);
  const tree = useMemo(() => {
    if (search === '') return buildSessionTree(leaves, home);
    const matching = new Set(
      fuzzyRank(search, leaves, (leaf) => `${leaf.item.title} ${shownPathOf(leaf.folder, home)}`),
    );
    return buildSessionTree(
      leaves.filter((leaf) => matching.has(leaf)),
      home,
    );
  }, [leaves, search, home]);
  const rows = useMemo(() => {
    const highlightPath = new Set(
      highlightedSessionId === null ? [] : ancestorKeysOf(tree, highlightedSessionId),
    );
    const startsCollapsed = search === '' && collapsedByDefault(leaves.length);
    return visibleTreeRows(
      tree,
      (key) => expandedByHand.get(key) ?? (highlightPath.has(key) || !startsCollapsed),
    );
  }, [tree, highlightedSessionId, search, leaves.length, expandedByHand]);
  const indexOfKey = (key: string | null) =>
    key === null ? -1 : rows.findIndex((row) => row.node.key === key);
  const firstSessionIndex = rows.findIndex((row) => row.node.kind === 'session');
  const fallbackIndex = [indexOfKey(highlightedSessionId), firstSessionIndex, 0].find(
    (index) => index !== -1,
  );
  const chosenIndex = indexOfKey(chosenKey);
  const activeIndex =
    rows.length === 0 ? -1 : chosenIndex === -1 ? (fallbackIndex ?? 0) : chosenIndex;
  const rowId = useCallback((index: number) => `${treeId}-row-${String(index)}`, [treeId]);

  useEffect(() => {
    if (activeIndex === -1) return;
    const row = document.getElementById(`${treeId}-row-${String(activeIndex)}`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, treeId]);

  const setExpanded = useCallback((key: string, expanded: boolean) => {
    setExpandedByHand((previous) => new Map(previous).set(key, expanded));
  }, []);

  const choose = useCallback(
    (session: PickerSession) => {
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
    },
    [onOpenCard, pending, perform],
  );

  const pick = useCallback(
    (index: number) => {
      const row = rows[index];
      if (row === undefined) return;
      if (row.node.kind === 'session') choose(row.node.item.session);
      else setExpanded(row.node.key, row.expanded !== true);
    },
    [rows, choose, setExpanded],
  );

  const activate = useCallback(
    (index: number) => {
      setChosenKey(rows[index]?.node.key ?? null);
    },
    [rows],
  );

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
    <dialog {...dialogProps} className="picker list-picker" aria-label="Add a session">
      {closable && <SheetBar title="Add a session" onClose={onClose} />}
      {startingNew ? (
        <div className="picker-body">
          <NewSessionForm
            projects={projects}
            space={space}
            defaultFolder={defaultFolder}
            onStarted={onOpenCard}
            onBack={() => {
              setStartingNew(false);
            }}
          />
        </div>
      ) : (
        <>
          {startsSessions && (
            <button
              type="button"
              className="picker-new-session"
              onClick={() => {
                setStartingNew(true);
              }}
            >
              <IconLabel icon={icons.plus}>New session</IconLabel>
            </button>
          )}
          <div className="picker-body">
            <div className="picker-search">
              <IconLabel icon={icons.search} />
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
              {!limited && (
                <button
                  type="button"
                  className="side-panel-tool"
                  aria-label="All sessions on this machine"
                  title="All sessions on this machine"
                  aria-pressed={allSessions}
                  onClick={() => {
                    allSessionsSetting.write(!allSessions);
                  }}
                >
                  <IconLabel icon={icons.layers} />
                </button>
              )}
            </div>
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
                No other live sessions. Start one with <code>tabline run</code> in a project, or
                open a card with <kbd>Ctrl+K</kbd>.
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
              now={openedAt}
              pending={pending}
              onActivate={activate}
              onPick={pick}
              onKeyDown={(event) => {
                followKey(event, true);
              }}
            />
          </div>
        </>
      )}
    </dialog>
  );
}
