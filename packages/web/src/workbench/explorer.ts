import {
  agentsAwaitedBy,
  type CardSummary,
  type MachineSession,
  type Project,
  type SessionSummary,
} from '@tracker/core/types';
import { agentsOf, type GroupName, groupOf, groupOfSession } from './groups.ts';
import { iconOfSessions } from './session-icon.ts';
import { sessionTitleOf } from './session-list.ts';
import { ancestorKeysOf, shownPathOf, type TreeLeafInput, type TreeNode } from './session-tree.ts';
import { createStoredSetting } from './stored-setting.ts';

export interface ExplorerItem {
  readonly title: string;
  readonly icon: string | null;
  readonly lastActivityAt: string;
  readonly group: GroupName | null;
  readonly agents: number;
  readonly running: boolean;
  readonly makesCard: boolean;
  readonly closable: boolean;
  readonly cardId: number | null;
  readonly session: SessionSummary | null;
  readonly pastSessionId: string | null;
}

export const defaultExplorerWidth = 260;
export const minExplorerWidth = 180;
export const maxExplorerWidth = 560;
export const minEditorWidth = 360;

export function explorerWidthLimit(containerWidth: number | null): number {
  if (containerWidth === null) return maxExplorerWidth;
  return Math.max(minExplorerWidth, Math.min(maxExplorerWidth, containerWidth - minEditorWidth));
}

export function fitExplorerWidth(width: number, containerWidth: number | null): number {
  return Math.max(minExplorerWidth, Math.min(width, explorerWidthLimit(containerWidth)));
}

export function explorerKeyOfCard(cardId: number): string {
  return `card:${String(cardId)}`;
}

function explorerKeyOfSession(sessionId: string): string {
  return `session:${sessionId}`;
}

function cardLeaf(summary: CardSummary, projects: readonly Project[]): TreeLeafInput<ExplorerItem> {
  const session = summary.currentSession ?? summary.latestSession;
  const projectPath = projects.find((project) => project.id === summary.card.projectId)?.path;
  return {
    key: explorerKeyOfCard(summary.card.id),
    folder: session?.cwd ?? projectPath ?? '',
    item: {
      title: summary.card.title,
      icon: iconOfSessions(summary.currentSession, summary.latestSession),
      lastActivityAt: summary.latestSession?.lastActivityAt ?? summary.card.updatedAt,
      group: groupOf(summary),
      agents: agentsOf(summary),
      running: true,
      makesCard: false,
      closable: true,
      cardId: summary.card.id,
      session: null,
      pastSessionId: null,
    },
  };
}

function sessionLeaf(summary: SessionSummary): TreeLeafInput<ExplorerItem> {
  const { session } = summary;
  return {
    key: explorerKeyOfSession(session.id),
    folder: session.cwd ?? summary.projectPath,
    item: {
      title: sessionTitleOf(summary),
      icon: session.icon,
      lastActivityAt: session.lastActivityAt,
      group: groupOfSession(session) ?? 'idle',
      agents: agentsAwaitedBy(session),
      running: true,
      makesCard: false,
      closable: false,
      cardId: session.cardId,
      session: summary,
      pastSessionId: null,
    },
  };
}

function pastSessionLeaf(machine: MachineSession): TreeLeafInput<ExplorerItem> {
  return {
    key: explorerKeyOfSession(machine.id),
    folder: machine.cwd,
    item: {
      title: machine.title,
      icon: null,
      lastActivityAt: machine.lastActivityAt,
      group: null,
      agents: 0,
      running: false,
      makesCard: false,
      closable: false,
      cardId: null,
      session: null,
      pastSessionId: machine.id,
    },
  };
}

function newestFirst(
  left: TreeLeafInput<ExplorerItem>,
  right: TreeLeafInput<ExplorerItem>,
): number {
  const leftAt = Date.parse(left.item.lastActivityAt);
  const rightAt = Date.parse(right.item.lastActivityAt);
  return rightAt - leftAt;
}

export function explorerLeavesOf(
  openCards: readonly CardSummary[],
  sessions: readonly SessionSummary[],
  projects: readonly Project[],
  pastSessions: readonly MachineSession[] = [],
): readonly TreeLeafInput<ExplorerItem>[] {
  const openCardIds = new Set(openCards.map((summary) => summary.card.id));
  const shownSessionIds = new Set([
    ...sessions.map((summary) => summary.session.id),
    ...openCards.flatMap(({ currentSession, latestSession }) =>
      [currentSession, latestSession].flatMap((session) => (session === null ? [] : [session.id])),
    ),
  ]);
  return [
    ...openCards.map((summary) => cardLeaf(summary, projects)),
    ...sessions
      .filter(
        (summary) => summary.session.cardId === null || !openCardIds.has(summary.session.cardId),
      )
      .map(sessionLeaf),
    ...pastSessions.filter((machine) => !shownSessionIds.has(machine.id)).map(pastSessionLeaf),
  ].sort(newestFirst);
}

export function leavesMatching(
  leaves: readonly TreeLeafInput<ExplorerItem>[],
  query: string,
  home: string | null,
): readonly TreeLeafInput<ExplorerItem>[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') return leaves;
  return leaves.filter(
    (leaf) =>
      leaf.item.title.toLowerCase().includes(wanted) ||
      shownPathOf(leaf.folder, home).toLowerCase().includes(wanted),
  );
}

export function folderKeysOf<T>(nodes: readonly TreeNode<T>[]): readonly string[] {
  return nodes.flatMap((node) =>
    node.kind === 'folder' ? [node.key, ...folderKeysOf(node.children)] : [],
  );
}

export function withRevealed<T>(
  collapsed: readonly string[],
  nodes: readonly TreeNode<T>[],
  activeKey: string | null,
): readonly string[] {
  if (activeKey === null) return collapsed;
  const ancestors = new Set(ancestorKeysOf(nodes, activeKey));
  if (!collapsed.some((key) => ancestors.has(key))) return collapsed;
  return collapsed.filter((key) => !ancestors.has(key));
}

export function parseExplorerWidth(raw: string | null): number {
  const width = Number(raw ?? '');
  if (raw === null || raw.trim() === '' || !Number.isFinite(width)) return defaultExplorerWidth;
  return Math.min(maxExplorerWidth, Math.max(minExplorerWidth, Math.round(width)));
}

export function parseCollapsedFolders(raw: string | null): readonly string[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string')
      : [];
  } catch {
    return [];
  }
}

export const explorerShownSetting = createStoredSetting(
  'tracker.explorer',
  (raw) => raw !== 'hidden',
  (shown) => (shown ? 'shown' : 'hidden'),
);

export const explorerAllSessionsSetting = createStoredSetting(
  'tracker.explorerAllSessions',
  (raw) => raw === 'on',
  (enabled) => (enabled ? 'on' : 'off'),
);

export const explorerWidthSetting = createStoredSetting(
  'tracker.explorerWidth',
  parseExplorerWidth,
  (width) => String(width),
);

export const explorerCollapsedSetting = createStoredSetting(
  'tracker.explorerCollapsed',
  parseCollapsedFolders,
  (collapsed) => JSON.stringify(collapsed),
);
