import { type CSSProperties, type KeyboardEvent, memo } from 'react';
import { timeSince } from '../time.ts';
import type { GroupName } from '../workbench/groups.ts';
import type { VisibleTreeRow } from '../workbench/session-tree.ts';
import { SessionIcon } from './SessionIcon.tsx';
import { SessionIndicator, stateNameOf } from './SessionIndicator.tsx';

export interface SessionTreeEntry {
  readonly title: string;
  readonly icon: string | null;
  readonly lastActivityAt: string;
  readonly group: GroupName | null;
  readonly agents?: number;
  readonly running: boolean;
  readonly makesCard: boolean;
  readonly closable?: boolean;
}

export interface SessionTreeProps {
  readonly id: string;
  readonly rows: readonly VisibleTreeRow<SessionTreeEntry>[];
  readonly activeIndex: number;
  readonly selectedKey?: string | null;
  readonly followsPointer?: boolean;
  readonly rowId: (index: number) => string;
  readonly now: number;
  readonly pending: boolean;
  readonly onActivate: (index: number) => void;
  readonly onPick: (index: number) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  readonly onClose?: (index: number) => void;
  readonly inSidePanel?: boolean;
}

const middleButton = 1;

function countOf(sessionCount: number): string {
  return sessionCount === 1 ? '1 session' : `${String(sessionCount)} sessions`;
}

export function rowLabelOf(row: VisibleTreeRow<SessionTreeEntry>, now: number): string {
  const { node } = row;
  if (node.kind === 'folder') return `${node.label}, ${countOf(node.sessionCount)}`;
  const { title, group, agents, running, lastActivityAt } = node.item;
  const state = group !== null ? `, ${stateNameOf(group, agents)}` : running ? '' : ', not running';
  return `${title}${state}, ${timeSince(lastActivityAt, now)}`;
}

interface SessionTreeRowProps {
  readonly row: VisibleTreeRow<SessionTreeEntry>;
  readonly index: number;
  readonly id: string;
  readonly active: boolean;
  readonly selected: boolean;
  readonly followsPointer: boolean;
  readonly now: number;
  readonly pending: boolean;
  readonly onActivate: (index: number) => void;
  readonly onPick: (index: number) => void;
  readonly onClose: ((index: number) => void) | undefined;
  readonly inSidePanel: boolean;
}

function sameRow(
  left: VisibleTreeRow<SessionTreeEntry>,
  right: VisibleTreeRow<SessionTreeEntry>,
): boolean {
  if (left === right) return true;
  const leftNode = left.node;
  const rightNode = right.node;
  if (
    left.level !== right.level ||
    left.setSize !== right.setSize ||
    left.position !== right.position ||
    left.expanded !== right.expanded ||
    left.parentKey !== right.parentKey ||
    leftNode.key !== rightNode.key ||
    leftNode.kind !== rightNode.kind
  ) {
    return false;
  }
  if (leftNode.kind === 'folder' && rightNode.kind === 'folder') {
    return (
      leftNode.label === rightNode.label &&
      leftNode.path === rightNode.path &&
      leftNode.sessionCount === rightNode.sessionCount
    );
  }
  if (leftNode.kind === 'session' && rightNode.kind === 'session') {
    const a = leftNode.item;
    const b = rightNode.item;
    return (
      a.title === b.title &&
      a.icon === b.icon &&
      a.lastActivityAt === b.lastActivityAt &&
      a.group === b.group &&
      a.agents === b.agents &&
      a.running === b.running &&
      a.makesCard === b.makesCard &&
      a.closable === b.closable
    );
  }
  return false;
}

function sameRowProps(previous: SessionTreeRowProps, next: SessionTreeRowProps): boolean {
  return (
    previous.index === next.index &&
    previous.id === next.id &&
    previous.active === next.active &&
    previous.selected === next.selected &&
    previous.followsPointer === next.followsPointer &&
    previous.now === next.now &&
    previous.pending === next.pending &&
    previous.onActivate === next.onActivate &&
    previous.onPick === next.onPick &&
    previous.onClose === next.onClose &&
    previous.inSidePanel === next.inSidePanel &&
    sameRow(previous.row, next.row)
  );
}

const SessionTreeRow = memo(function SessionTreeRow({
  row,
  index,
  id,
  active,
  selected,
  followsPointer,
  now,
  pending,
  onActivate,
  onPick,
  onClose,
  inSidePanel,
}: SessionTreeRowProps) {
  const { node } = row;
  const closeRow = node.kind === 'session' && node.item.closable === true ? onClose : undefined;
  const classes = [
    'picker-row',
    'tree-row',
    node.kind === 'folder' ? 'tree-folder' : 'tree-session',
    node.kind === 'session' && !node.item.running ? 'tree-session-history' : '',
    active ? 'picker-row-active' : '',
    selected ? 'tree-row-selected' : '',
    inSidePanel ? 'side-panel-item' : '',
    inSidePanel && selected ? 'side-panel-item-selected' : '',
  ];
  return (
    <div
      id={id}
      role="treeitem"
      tabIndex={-1}
      aria-label={rowLabelOf(row, now)}
      aria-level={row.level}
      aria-setsize={row.setSize}
      aria-posinset={row.position}
      aria-selected={selected}
      aria-expanded={row.expanded ?? undefined}
      aria-disabled={node.kind === 'session' && node.item.makesCard && pending ? true : undefined}
      className={classes.filter((name) => name !== '').join(' ')}
      style={{ '--tree-depth': row.level - 1 } as CSSProperties}
      title={node.kind === 'folder' ? node.path : undefined}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onMouseMove={() => {
        if (followsPointer && !active) onActivate(index);
      }}
      onAuxClick={(event) => {
        if (event.button === middleButton) closeRow?.(index);
      }}
      onClick={() => {
        onActivate(index);
        onPick(index);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        event.stopPropagation();
        onPick(index);
      }}
    >
      {node.kind === 'folder' ? (
        <>
          <span className="tree-disclosure" aria-hidden="true" />
          <span className="picker-title tree-folder-label">{node.label}</span>
          <span className="picker-aside picker-time" aria-hidden="true">
            {node.sessionCount}
          </span>
        </>
      ) : (
        <>
          {node.item.group !== null ? (
            <SessionIndicator group={node.item.group} agents={node.item.agents ?? 0} />
          ) : (
            <span className="tree-leaf-mark" aria-hidden="true" />
          )}
          <span className="picker-title">
            <SessionIcon icon={node.item.icon} />
            {node.item.title}
          </span>
          <span className="picker-aside picker-time" aria-hidden="true">
            {timeSince(node.item.lastActivityAt, now)}
          </span>
          {closeRow !== undefined && (
            <button
              type="button"
              className="tree-row-close"
              aria-hidden="true"
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation();
                closeRow(index);
              }}
            >
              ×
            </button>
          )}
        </>
      )}
    </div>
  );
}, sameRowProps);

export function SessionTree({
  id,
  rows,
  activeIndex,
  selectedKey,
  followsPointer = true,
  rowId,
  now,
  pending,
  onActivate,
  onPick,
  onKeyDown,
  onClose,
  inSidePanel = false,
}: SessionTreeProps) {
  return (
    <div
      className="picker-list session-tree"
      role="tree"
      id={id}
      aria-label="Sessions"
      tabIndex={0}
      aria-activedescendant={activeIndex === -1 ? undefined : rowId(activeIndex)}
      onKeyDown={onKeyDown}
    >
      {rows.map((row, index) => (
        <SessionTreeRow
          key={row.node.key}
          row={row}
          index={index}
          id={rowId(index)}
          active={index === activeIndex}
          selected={
            selectedKey === undefined ? index === activeIndex : row.node.key === selectedKey
          }
          followsPointer={followsPointer}
          now={now}
          pending={pending}
          onActivate={onActivate}
          onPick={onPick}
          onClose={onClose}
          inSidePanel={inSidePanel}
        />
      ))}
    </div>
  );
}
