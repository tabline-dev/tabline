import { describe, expect, it } from 'vitest';
import {
  ancestorKeysOf,
  buildSessionTree,
  collapsedByDefault,
  type TreeLeafInput,
  treeKeyAction,
  type VisibleTreeRow,
  visibleTreeRows,
} from '../src/workbench/session-tree.ts';

const leaf = (key: string, folder: string): TreeLeafInput<string> => ({ key, folder, item: key });

function outline(rows: readonly VisibleTreeRow<string>[]): string[] {
  return rows.map((row) => {
    const indent = '  '.repeat(row.level - 1);
    if (row.node.kind === 'session') return `${indent}${row.node.item}`;
    return `${indent}${row.expanded ? 'v' : '>'} ${row.node.label}`;
  });
}

const everythingOpen = () => true;

describe('buildSessionTree', () => {
  it('places sessions under their folders and merges folders that hold a single folder', () => {
    const tree = buildSessionTree(
      [
        leaf('wcs-a', '/home/someone/flashphoner/WCS'),
        leaf('web', '/home/someone/flashphoner/web/sdk'),
        leaf('wcs-b', '/home/someone/flashphoner/WCS'),
        leaf('infra', '/srv/infra'),
      ],
      '/home/someone',
    );
    expect(outline(visibleTreeRows(tree, everythingOpen))).toEqual([
      'v ~/flashphoner',
      '  v WCS',
      '    wcs-a',
      '    wcs-b',
      '  v web/sdk',
      '    web',
      'v /srv/infra',
      '  infra',
    ]);
  });

  it('keeps the full path when no home folder is known', () => {
    const tree = buildSessionTree([leaf('a', '/home/someone/app')], null);
    expect(outline(visibleTreeRows(tree, everythingOpen))).toEqual(['v /home/someone/app', '  a']);
  });

  it('lists sessions of a folder before its subfolders and keeps their given order', () => {
    const tree = buildSessionTree(
      [
        leaf('nested', '/work/app/packages/web'),
        leaf('newer', '/work/app'),
        leaf('other', '/work/api'),
        leaf('older', '/work/app'),
      ],
      null,
    );
    expect(outline(visibleTreeRows(tree, everythingOpen))).toEqual([
      'v /work',
      '  v api',
      '    other',
      '  v app',
      '    newer',
      '    older',
      '    v packages/web',
      '      nested',
    ]);
  });

  it('counts the sessions inside each folder', () => {
    const [top] = buildSessionTree(
      [leaf('a', '/work/app'), leaf('b', '/work/api'), leaf('c', '/work/api')],
      null,
    );
    expect(top).toMatchObject({ kind: 'folder', label: '/work', sessionCount: 3, path: '/work' });
  });

  it('shows the home folder itself as ~', () => {
    const tree = buildSessionTree([leaf('a', '/home/someone')], '/home/someone');
    expect(outline(visibleTreeRows(tree, everythingOpen))).toEqual(['v ~', '  a']);
  });
});

describe('visibleTreeRows', () => {
  const tree = buildSessionTree(
    [leaf('a1', '/work/app'), leaf('a2', '/work/app'), leaf('b1', '/work/api')],
    null,
  );

  it('hides what lies inside a collapsed folder', () => {
    const rows = visibleTreeRows(tree, (key) => key !== '/work/app');
    expect(outline(rows)).toEqual(['v /work', '  v api', '    b1', '  > app']);
  });

  it('gives each row its level, set size and position among its siblings', () => {
    const rows = visibleTreeRows(tree, everythingOpen);
    expect(rows.map((row) => [row.level, row.position, row.setSize, row.parentKey])).toEqual([
      [1, 1, 1, null],
      [2, 1, 2, '/work'],
      [3, 1, 1, '/work/api'],
      [2, 2, 2, '/work'],
      [3, 1, 2, '/work/app'],
      [3, 2, 2, '/work/app'],
    ]);
  });
});

describe('collapsedByDefault', () => {
  it('starts folders open under 30 sessions and closed from 30 on', () => {
    expect(collapsedByDefault(29)).toBe(false);
    expect(collapsedByDefault(30)).toBe(true);
  });
});

describe('ancestorKeysOf', () => {
  it('names every folder on the way to a session', () => {
    const tree = buildSessionTree([leaf('deep', '/work/app/web'), leaf('x', '/work/api')], null);
    expect(ancestorKeysOf(tree, 'deep')).toEqual(['/work', '/work/app/web']);
    expect(ancestorKeysOf(tree, 'missing')).toEqual([]);
  });
});

describe('treeKeyAction', () => {
  const tree = buildSessionTree(
    [leaf('a1', '/work/app'), leaf('a2', '/work/app'), leaf('b1', '/work/api')],
    null,
  );
  const open = visibleTreeRows(tree, everythingOpen);
  const apiClosed = visibleTreeRows(tree, (key) => key !== '/work/api');

  it('moves down and up without wrapping', () => {
    expect(treeKeyAction(open, 0, 'ArrowDown')).toEqual({ kind: 'move', index: 1 });
    expect(treeKeyAction(open, 5, 'ArrowDown')).toEqual({ kind: 'move', index: 5 });
    expect(treeKeyAction(open, 0, 'ArrowUp')).toEqual({ kind: 'move', index: 0 });
    expect(treeKeyAction(open, 3, 'ArrowUp')).toEqual({ kind: 'move', index: 2 });
  });

  it('jumps to the first and the last row with Home and End', () => {
    expect(treeKeyAction(open, 3, 'Home')).toEqual({ kind: 'move', index: 0 });
    expect(treeKeyAction(open, 0, 'End')).toEqual({ kind: 'move', index: 5 });
  });

  it('opens a closed folder with Right and then steps into it', () => {
    expect(treeKeyAction(apiClosed, 1, 'ArrowRight')).toEqual({
      kind: 'expand',
      key: '/work/api',
    });
    expect(treeKeyAction(open, 1, 'ArrowRight')).toEqual({ kind: 'move', index: 2 });
    expect(treeKeyAction(open, 2, 'ArrowRight')).toBeNull();
  });

  it('closes an open folder with Left, otherwise goes to the parent folder', () => {
    expect(treeKeyAction(open, 1, 'ArrowLeft')).toEqual({ kind: 'collapse', key: '/work/api' });
    expect(treeKeyAction(open, 5, 'ArrowLeft')).toEqual({ kind: 'move', index: 3 });
    expect(treeKeyAction(apiClosed, 1, 'ArrowLeft')).toEqual({ kind: 'move', index: 0 });
    expect(treeKeyAction(open, 0, 'ArrowLeft')).toEqual({ kind: 'collapse', key: '/work' });
  });

  it('opens a session with Enter and toggles a folder', () => {
    expect(treeKeyAction(open, 2, 'Enter')).toEqual({ kind: 'choose', index: 2 });
    expect(treeKeyAction(open, 1, 'Enter')).toEqual({ kind: 'collapse', key: '/work/api' });
    expect(treeKeyAction(apiClosed, 1, 'Enter')).toEqual({ kind: 'expand', key: '/work/api' });
  });

  it('ignores other keys and an empty tree', () => {
    expect(treeKeyAction(open, 0, 'a')).toBeNull();
    expect(treeKeyAction([], -1, 'ArrowDown')).toBeNull();
  });
});
