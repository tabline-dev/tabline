import type { CardSummary, Project, SessionSummary } from '@tracker/core/types';
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { resumeMachineSession } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useDevicePermissions } from '../workbench/device-access.ts';
import {
  type ExplorerItem,
  explorerAllSessionsSetting,
  explorerCollapsedSetting,
  explorerKeyOfCard,
  explorerLeavesOf,
  folderKeysOf,
  leavesMatching,
  withRevealed,
} from '../workbench/explorer.ts';
import { ensureCardOfSession } from '../workbench/session-list.ts';
import { buildSessionTree, treeKeyAction, visibleTreeRows } from '../workbench/session-tree.ts';
import { useStoredSetting } from '../workbench/stored-setting.ts';
import { useMachineSessions } from '../workbench/use-machine-sessions.ts';
import { useMinuteClock } from '../workbench/use-minute-clock.ts';
import { SessionTree } from './SessionTree.tsx';
import { SidePanelFilter, SidePanelHeader } from './SidePanel.tsx';

const allSessionsTitle = 'Showing only open tabs; show all sessions, past ones too';

export interface SessionExplorerProps {
  readonly openCards: readonly CardSummary[];
  readonly sessions: readonly SessionSummary[];
  readonly projects: readonly Project[];
  readonly activeCardId: number | null;
  readonly userHome: string | null;
  readonly spaceId: number | null;
  readonly width: number;
  readonly onActivate: (cardId: number) => void;
  readonly onOpenCard: (cardId: number) => void;
  readonly onCloseTab: (cardId: number) => void;
  readonly onHide: () => void;
}

export function SessionExplorer({
  openCards,
  sessions,
  projects,
  activeCardId,
  userHome,
  spaceId,
  width,
  onActivate,
  onOpenCard,
  onCloseTab,
  onHide,
}: SessionExplorerProps) {
  const now = useMinuteClock();
  const treeId = useId();
  const [query, setQuery] = useState('');
  const collapsed = useStoredSetting(explorerCollapsedSetting);
  const { error, pending, perform } = useAction();
  const [ignoredWhilePending, setIgnoredWhilePending] = useState(false);
  const activeKey = activeCardId === null ? null : explorerKeyOfCard(activeCardId);
  const [cursorKey, setCursorKey] = useState<string | null>(activeKey);
  const [cursorFollows, setCursorFollows] = useState(activeKey);
  if (cursorFollows !== activeKey) {
    setCursorFollows(activeKey);
    setCursorKey(activeKey);
  }
  const limited = useDevicePermissions()?.access === 'limited';
  const everySession = useStoredSetting(explorerAllSessionsSetting);
  const machine = useMachineSessions(everySession && !limited, spaceId);
  const pastSessions = machine.list?.machine;
  const leaves = useMemo(
    () => explorerLeavesOf(openCards, everySession ? sessions : [], projects, pastSessions),
    [openCards, sessions, projects, everySession, pastSessions],
  );
  const filtering = query.trim() !== '';
  const fullTree = useMemo(() => buildSessionTree(leaves, userHome), [leaves, userHome]);
  const tree = useMemo(
    () =>
      filtering ? buildSessionTree(leavesMatching(leaves, query, userHome), userHome) : fullTree,
    [filtering, fullTree, leaves, query, userHome],
  );
  const activeIsListed = activeKey !== null && leaves.some((leaf) => leaf.key === activeKey);
  const revealTarget = activeIsListed ? activeKey : null;
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  if (revealedKey !== revealTarget) setRevealedKey(revealTarget);
  const treeToReveal = useEffectEvent(() => fullTree);
  useLayoutEffect(() => {
    const current = explorerCollapsedSetting.read();
    const next = withRevealed(current, treeToReveal(), revealedKey);
    if (next !== current) explorerCollapsedSetting.write(next);
  }, [revealedKey]);
  const rows = useMemo(() => {
    const closed = new Set(collapsed);
    return visibleTreeRows(tree, (key) => filtering || !closed.has(key));
  }, [tree, collapsed, filtering]);
  const folderKeys = useMemo(() => folderKeysOf(fullTree), [fullTree]);
  const everyFolderCollapsed =
    folderKeys.length > 0 && folderKeys.every((key) => collapsed.includes(key));
  const foldLabel = everyFolderCollapsed ? 'Expand all' : 'Collapse all';
  const indexOfKey = (key: string | null) =>
    key === null ? -1 : rows.findIndex((row) => row.node.key === key);
  const cursorIndex = indexOfKey(cursorKey);
  const activeIndex = rows.length === 0 ? -1 : cursorIndex === -1 ? 0 : cursorIndex;
  const rowId = useCallback((index: number) => `${treeId}-row-${String(index)}`, [treeId]);
  const activeRowIndex = indexOfKey(activeKey);

  useEffect(() => {
    if (activeRowIndex === -1) return;
    document.getElementById(rowId(activeRowIndex))?.scrollIntoView({ block: 'nearest' });
  }, [activeRowIndex, rowId]);

  const setExpanded = useCallback((key: string, expanded: boolean) => {
    const others = explorerCollapsedSetting.read().filter((closed) => closed !== key);
    explorerCollapsedSetting.write(expanded ? others : [...others, key]);
  }, []);

  const open = useCallback(
    (item: ExplorerItem) => {
      if (item.closable && item.cardId !== null) {
        onActivate(item.cardId);
        return;
      }
      const { session, pastSessionId } = item;
      if (session !== null && session.session.cardId !== null) {
        onOpenCard(session.session.cardId);
        return;
      }
      if (pending) {
        setIgnoredWhilePending(true);
        return;
      }
      setIgnoredWhilePending(false);
      perform(async () => {
        if (session !== null) onOpenCard(await ensureCardOfSession(session));
        else if (pastSessionId !== null) {
          onOpenCard((await resumeMachineSession(pastSessionId)).cardId);
        }
      });
    },
    [onActivate, onOpenCard, pending, perform],
  );

  const latest = useRef({ rows, open, filtering, onCloseTab });
  useLayoutEffect(() => {
    latest.current = { rows, open, filtering, onCloseTab };
  });

  const pick = useCallback(
    (index: number) => {
      const current = latest.current;
      const row = current.rows[index];
      if (row === undefined) return;
      if (row.node.kind === 'session') current.open(row.node.item);
      else if (!current.filtering) setExpanded(row.node.key, row.expanded !== true);
    },
    [setExpanded],
  );

  const moveCursor = useCallback((index: number) => {
    setCursorKey(latest.current.rows[index]?.node.key ?? null);
  }, []);

  const closeTab = useCallback((index: number) => {
    const current = latest.current;
    const row = current.rows[index];
    if (row?.node.kind === 'session' && row.node.item.closable && row.node.item.cardId !== null) {
      current.onCloseTab(row.node.item.cardId);
    }
  }, []);

  const followKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Delete') {
      event.preventDefault();
      closeTab(activeIndex);
      return;
    }
    const action = treeKeyAction(rows, activeIndex, event.key);
    if (action === null) return;
    event.preventDefault();
    if (action.kind === 'move') moveCursor(action.index);
    else if (action.kind === 'expand') setExpanded(action.key, true);
    else if (action.kind === 'collapse') setExpanded(action.key, false);
    else pick(action.index);
  };

  return (
    <aside
      className="explorer side-panel"
      aria-label="Explorer"
      style={{ width: `${String(width)}px` }}
    >
      <SidePanelHeader title="Explorer" level={2}>
        <button
          type="button"
          className="side-panel-tool"
          aria-label="Show all sessions"
          title={everySession ? 'Showing all sessions; show only open tabs' : allSessionsTitle}
          aria-pressed={everySession}
          onClick={() => {
            explorerAllSessionsSetting.write(!everySession);
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M8 2.5L14 5.5 8 8.5 2 5.5zM2 8.2l6 3 6-3M2 10.9l6 3 6-3" />
          </svg>
        </button>
        <button
          type="button"
          className="side-panel-tool"
          aria-label={foldLabel}
          title={foldLabel}
          onClick={() => {
            explorerCollapsedSetting.write(everyFolderCollapsed ? [] : folderKeys);
            if (!everyFolderCollapsed) setCursorKey(null);
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path
              d={
                everyFolderCollapsed
                  ? 'M4 4l4 3.5L12 4M4 9.5l4 3.5 4-3.5'
                  : 'M4 7l4-3.5L12 7M4 12.5L8 9l4 3.5'
              }
            />
          </svg>
        </button>
        <button
          type="button"
          className="side-panel-tool"
          aria-label="Hide the Explorer"
          title="Hide the Explorer (Alt+E)"
          onClick={onHide}
        >
          ×
        </button>
      </SidePanelHeader>
      <SidePanelFilter
        label="Filter sessions"
        placeholder="Filter by name or folder"
        value={query}
        onChange={setQuery}
      />
      {error !== null && (
        <p role="alert" className="picker-error error">
          {error}
        </p>
      )}
      {pending && ignoredWhilePending && (
        <p role="alert" className="picker-error error">
          Still opening the previous session
        </p>
      )}
      {machine.failure !== null && (
        <p role="alert" className="picker-error error">
          {`Could not read the sessions on this machine: ${machine.failure}`}
        </p>
      )}
      {leaves.length === 0 && (
        <p className="explorer-note">
          {everySession ? 'No sessions in this space' : 'No open tabs'}
        </p>
      )}
      {leaves.length > 0 && rows.length === 0 && (
        <p className="explorer-note">No matching sessions</p>
      )}
      <SessionTree
        id={treeId}
        rows={rows}
        activeIndex={activeIndex}
        selectedKey={activeKey}
        followsPointer={false}
        rowId={rowId}
        now={now}
        pending={pending}
        onActivate={moveCursor}
        onPick={pick}
        onKeyDown={followKey}
        onClose={closeTab}
        inSidePanel
      />
    </aside>
  );
}
