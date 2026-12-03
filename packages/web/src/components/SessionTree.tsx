import type { CSSProperties, KeyboardEvent } from 'react';
import type { VisibleTreeRow } from '../workbench/session-tree.ts';
import { SessionIndicator } from './SessionIndicator.tsx';

export interface SessionTreeEntry {
  readonly title: string;
  readonly lastActivityAt: string;
  readonly paused: boolean;
  readonly running: boolean;
  readonly busy: boolean;
}

export interface SessionTreeProps {
  readonly id: string;
  readonly rows: readonly VisibleTreeRow<SessionTreeEntry>[];
  readonly activeIndex: number;
  readonly rowId: (index: number) => string;
  readonly timeOf: (iso: string) => string;
  readonly onActivate: (index: number) => void;
  readonly onPick: (index: number) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}

function countOf(sessionCount: number): string {
  return sessionCount === 1 ? '1 session' : `${String(sessionCount)} sessions`;
}

export function rowLabelOf(
  row: VisibleTreeRow<SessionTreeEntry>,
  timeOf: (iso: string) => string,
): string {
  const { node } = row;
  if (node.kind === 'folder') return `${node.label}, ${countOf(node.sessionCount)}`;
  const { title, paused, running, lastActivityAt } = node.item;
  const state = paused ? ', paused' : running ? '' : ', not running';
  return `${title}${state}, ${timeOf(lastActivityAt)}`;
}

export function SessionTree({
  id,
  rows,
  activeIndex,
  rowId,
  timeOf,
  onActivate,
  onPick,
  onKeyDown,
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
      {rows.map((row, index) => {
        const active = index === activeIndex;
        const { node } = row;
        const classes = [
          'picker-row',
          'tree-row',
          node.kind === 'folder' ? 'tree-folder' : 'tree-session',
          node.kind === 'session' && !node.item.running ? 'tree-session-history' : '',
          active ? 'picker-row-active' : '',
        ];
        return (
          <div
            key={node.key}
            id={rowId(index)}
            role="treeitem"
            tabIndex={-1}
            aria-label={rowLabelOf(row, timeOf)}
            aria-level={row.level}
            aria-setsize={row.setSize}
            aria-posinset={row.position}
            aria-selected={active}
            aria-expanded={row.expanded ?? undefined}
            aria-disabled={node.kind === 'session' && node.item.busy ? true : undefined}
            className={classes.filter((name) => name !== '').join(' ')}
            style={{ '--tree-depth': row.level - 1 } as CSSProperties}
            title={node.kind === 'folder' ? node.path : undefined}
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onMouseMove={() => {
              if (!active) onActivate(index);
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
                {node.item.paused ? (
                  <SessionIndicator group="paused" />
                ) : (
                  <span className="tree-leaf-mark" aria-hidden="true" />
                )}
                <span className="picker-title">{node.item.title}</span>
                <span className="picker-aside picker-time" aria-hidden="true">
                  {timeOf(node.item.lastActivityAt)}
                </span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
