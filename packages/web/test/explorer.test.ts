import { describe, expect, it } from 'vitest';
import {
  type ExplorerItem,
  explorerKeyOfCard,
  explorerLeavesOf,
  explorerWidthLimit,
  fitExplorerWidth,
  folderKeysOf,
  leavesMatching,
  parseCollapsedFolders,
  parseExplorerWidth,
  withRevealed,
} from '../src/workbench/explorer.ts';
import { groupOf } from '../src/workbench/groups.ts';
import {
  buildSessionTree,
  type TreeLeafInput,
  type VisibleTreeRow,
  visibleTreeRows,
} from '../src/workbench/session-tree.ts';
import { summaryOf } from './card-summaries.ts';
import { sessionSummaryOf } from './session-summaries.ts';

const projects = [
  { id: 1, name: 'tracker', path: '/home/someone/Projects/tracker' },
  { id: 2, name: 'infra', path: '/srv/infra' },
];

function outline(rows: readonly VisibleTreeRow<ExplorerItem>[]): string[] {
  return rows.map((row) => {
    const indent = '  '.repeat(row.level - 1);
    if (row.node.kind === 'session') return `${indent}${row.node.item.title}`;
    return `${indent}${row.expanded ? 'v' : '>'} ${row.node.label}`;
  });
}

const titlesOf = (leaves: readonly TreeLeafInput<ExplorerItem>[]) =>
  leaves.map((leaf) => leaf.item.title);

describe('explorerLeavesOf', () => {
  it('groups open cards by the folder of their session, collapsing single-folder chains', () => {
    const leaves = explorerLeavesOf(
      [
        summaryOf(1, {
          title: 'Board',
          sessionState: 'working',
          cwd: '/home/someone/Projects/tracker',
        }),
        summaryOf(2, { title: 'Relay', sessionState: 'idle', projectId: 2 }),
        summaryOf(3, {
          title: 'Web',
          sessionState: 'asking',
          cwd: '/home/someone/Projects/tracker/packages/web',
        }),
      ],
      [],
      projects,
    );
    const tree = buildSessionTree(leaves, '/home/someone');
    expect(outline(visibleTreeRows(tree, () => true))).toEqual([
      'v ~/Projects/tracker',
      '  Board',
      '  v packages/web',
      '    Web',
      'v /srv/infra',
      '  Relay',
    ]);
  });

  it('orders sessions by their latest activity, newest first', () => {
    const leaves = explorerLeavesOf(
      [
        summaryOf(1, {
          title: 'Older',
          sessionState: 'idle',
          lastActivityAt: '2026-12-01T09:00:00Z',
        }),
        summaryOf(2, {
          title: 'Newer',
          sessionState: 'idle',
          lastActivityAt: '2026-12-01T11:00:00Z',
        }),
      ],
      [sessionSummaryOf('s-1', { title: 'Middle', lastActivityAt: '2026-12-01T10:00:00Z' })],
      projects,
    );
    expect(titlesOf(leaves)).toEqual(['Newer', 'Middle', 'Older']);
  });

  it('adds the live sessions not open in a tab and leaves out the ones that are', () => {
    const leaves = explorerLeavesOf(
      [summaryOf(1, { title: 'Open', sessionState: 'working' })],
      [
        sessionSummaryOf('s-open', { cardId: 1, cardTitle: 'Open' }),
        sessionSummaryOf('s-card', { cardId: 7, cardTitle: 'Closed card', state: 'paused' }),
        sessionSummaryOf('s-loose', { title: 'Loose', state: 'asking', cwd: '/tmp/x' }),
      ],
      projects,
    );
    expect(
      leaves.map((leaf) => ({
        key: leaf.key,
        title: leaf.item.title,
        open: leaf.item.closable,
        group: leaf.item.group,
        cardId: leaf.item.cardId,
      })),
    ).toEqual([
      { key: explorerKeyOfCard(1), title: 'Open', open: true, group: 'working', cardId: 1 },
      { key: 'session:s-card', title: 'Closed card', open: false, group: 'paused', cardId: 7 },
      { key: 'session:s-loose', title: 'Loose', open: false, group: 'needs-you', cardId: null },
    ]);
    expect(leaves[2]?.folder).toBe('/tmp/x');
  });

  it('carries the icon the user set on the session', () => {
    const [leaf] = explorerLeavesOf(
      [summaryOf(1, { sessionState: 'idle', icon: '🚀' })],
      [],
      projects,
    );
    expect(leaf?.item.icon).toBe('🚀');
  });
});

describe('leavesMatching', () => {
  const leaves = explorerLeavesOf(
    [
      summaryOf(1, { title: 'Board tabs', sessionState: 'idle' }),
      summaryOf(2, { title: 'Relay', sessionState: 'idle', projectId: 2 }),
    ],
    [],
    projects,
  );

  it('keeps every session for an empty filter', () => {
    expect(titlesOf(leavesMatching(leaves, '  ', null))).toEqual(['Board tabs', 'Relay']);
  });

  it('matches the title regardless of case', () => {
    expect(titlesOf(leavesMatching(leaves, 'TABS', null))).toEqual(['Board tabs']);
  });

  it('matches the folder as shown, home folder as ~', () => {
    expect(titlesOf(leavesMatching(leaves, '~/projects', '/home/someone'))).toEqual(['Board tabs']);
    expect(titlesOf(leavesMatching(leaves, 'srv/inf', '/home/someone'))).toEqual(['Relay']);
  });
});

describe('explorer folders', () => {
  const tree = buildSessionTree(
    explorerLeavesOf(
      [
        summaryOf(1, { sessionState: 'idle', cwd: '/work/app' }),
        summaryOf(2, { sessionState: 'idle', cwd: '/work/app/web' }),
        summaryOf(3, { sessionState: 'idle', cwd: '/srv/infra' }),
      ],
      [],
      projects,
    ),
    null,
  );

  it('lists the key of every folder for Collapse all', () => {
    expect(folderKeysOf(tree)).toEqual(['/srv/infra', '/work/app', '/work/app/web']);
  });

  it('opens the folders on the way to the active session and keeps the others closed', () => {
    expect(
      withRevealed(['/work/app', '/work/app/web', '/srv/infra'], tree, explorerKeyOfCard(2)),
    ).toEqual(['/srv/infra']);
  });

  it('returns the same list when the active session is already in view', () => {
    const collapsed = ['/srv/infra'];
    expect(withRevealed(collapsed, tree, explorerKeyOfCard(1))).toBe(collapsed);
    expect(withRevealed(collapsed, tree, null)).toBe(collapsed);
  });
});

describe('explorer settings', () => {
  it('reads the remembered width within bounds and falls back to the default', () => {
    expect(parseExplorerWidth('300')).toBe(300);
    expect(parseExplorerWidth('20')).toBe(180);
    expect(parseExplorerWidth('9000')).toBe(560);
    expect(parseExplorerWidth(null)).toBe(260);
    expect(parseExplorerWidth('wide')).toBe(260);
  });

  it('reads the collapsed folders and ignores anything that is not a list of strings', () => {
    expect(parseCollapsedFolders('["/a","/b"]')).toEqual(['/a', '/b']);
    expect(parseCollapsedFolders('["/a",3]')).toEqual(['/a']);
    expect(parseCollapsedFolders('{')).toEqual([]);
    expect(parseCollapsedFolders(null)).toEqual([]);
  });
});

describe('fitExplorerWidth', () => {
  it('keeps the stored width while the editor keeps its minimum', () => {
    expect(fitExplorerWidth(560, 1400)).toBe(560);
    expect(fitExplorerWidth(260, 900)).toBe(260);
  });

  it('shrinks the displayed width on a narrow window, never below the floor', () => {
    expect(fitExplorerWidth(560, 700)).toBe(340);
    expect(fitExplorerWidth(560, 500)).toBe(180);
  });

  it('does not limit the width while the container is unmeasured', () => {
    expect(fitExplorerWidth(560, null)).toBe(560);
    expect(explorerWidthLimit(null)).toBe(560);
    expect(explorerWidthLimit(700)).toBe(340);
  });
});

describe('explorer session states', () => {
  it.each(['idle', 'working', 'asking', 'paused', 'done', 'ended'] as const)(
    'shows a %s session as the tabs do',
    (state) => {
      const [leaf] = explorerLeavesOf([], [sessionSummaryOf('s', { state, title: 'S' })], projects);
      expect(leaf?.item.group).toBe(groupOf(summaryOf(1, { sessionState: state })));
    },
  );
});
