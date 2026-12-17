import { describe, expect, it } from 'vitest';
import {
  defaultPaneLayout,
  dropSideOf,
  layoutAfterDock,
  layoutAfterDrop,
  layoutOfShown,
  layoutWithHidden,
  type PaneLayout,
  type PaneSplit,
  paneRegionsOf,
  parseLayoutOf,
  parsePhonePanes,
  parseStoredPaneLayout,
  phonePaneLayout,
  phonePaneOf,
  resizedLayout,
  splitAt,
  splitRegionsOf,
  splitReset,
  stackedTree,
  withEntryPane,
  withPhonePane,
} from '../src/workbench/pane-layout.ts';

const terminalOnTopTree: PaneSplit = {
  direction: 'column',
  firstPercent: 70,
  first: 'terminal',
  second: {
    direction: 'row',
    firstPercent: 50,
    first: 'card',
    second: { direction: 'row', firstPercent: 50, first: 'notes', second: 'files' },
  },
};

const terminalOnTop: PaneLayout = { tree: terminalOnTopTree, maximized: null };

const notesBesideFiles: PaneSplit = {
  direction: 'row',
  firstPercent: 50,
  first: 'notes',
  second: 'files',
};

const defaultSplit: PaneSplit = {
  direction: 'row',
  firstPercent: 40,
  first: { direction: 'column', firstPercent: 70, first: 'card', second: notesBesideFiles },
  second: 'terminal',
};

const cardNotesAndTerminal: PaneLayout = {
  tree: {
    direction: 'row',
    firstPercent: 40,
    first: { direction: 'column', firstPercent: 70, first: 'card', second: 'notes' },
    second: 'terminal',
  },
  maximized: null,
};

describe('defaultPaneLayout', () => {
  it('puts the card above the notes and files on the left at 40 percent and the terminal on the right', () => {
    expect(defaultPaneLayout).toEqual({ tree: defaultSplit, maximized: null });
  });
});

describe('parseStoredPaneLayout', () => {
  it('falls back to the default without a stored value or with broken JSON', () => {
    expect(parseStoredPaneLayout(null)).toEqual(defaultPaneLayout);
    expect(parseStoredPaneLayout('{oops')).toEqual(defaultPaneLayout);
    expect(parseStoredPaneLayout('[1,2]')).toEqual(defaultPaneLayout);
  });

  it('reads a stored layout back', () => {
    expect(parseStoredPaneLayout(JSON.stringify(terminalOnTop))).toEqual(terminalOnTop);
  });

  it('adds the Files pane beside the Notes of a layout stored before it existed', () => {
    const beforeFiles = {
      tree: {
        direction: 'column',
        firstPercent: 60,
        first: 'terminal',
        second: { direction: 'row', firstPercent: 30, first: 'notes', second: 'card' },
      },
      maximized: 'notes',
    };
    expect(parseStoredPaneLayout(JSON.stringify(beforeFiles))).toEqual({
      tree: {
        direction: 'column',
        firstPercent: 60,
        first: 'terminal',
        second: { direction: 'row', firstPercent: 30, first: notesBesideFiles, second: 'card' },
      },
      maximized: 'notes',
    });
  });

  it('reads a layout stored by the two-pane board as the default', () => {
    const twoPane = { direction: 'column', first: 'terminal', firstPercent: 70, maximized: null };
    expect(parseStoredPaneLayout(JSON.stringify(twoPane))).toEqual(defaultPaneLayout);
  });

  it('falls back to the default when a pane is missing, repeated or unknown', () => {
    const tree = (first: unknown, second: unknown) =>
      JSON.stringify({
        tree: {
          direction: 'row',
          firstPercent: 50,
          first,
          second: { direction: 'column', firstPercent: 50, first: 'notes', second },
        },
      });
    expect(parseStoredPaneLayout(tree('card', 'notes'))).toEqual(defaultPaneLayout);
    expect(parseStoredPaneLayout(tree('card', 'sidebar'))).toEqual(defaultPaneLayout);
    expect(
      parseStoredPaneLayout(
        JSON.stringify({ tree: { direction: 'row', firstPercent: 50, first: 'card' } }),
      ),
    ).toEqual(defaultPaneLayout);
  });

  it('falls back to the default for a split with an unknown direction or share', () => {
    const broken = (direction: unknown, firstPercent: unknown) =>
      JSON.stringify({
        tree: { ...terminalOnTopTree, direction, firstPercent },
      });
    expect(parseStoredPaneLayout(broken('diagonal', 50))).toEqual(defaultPaneLayout);
    expect(parseStoredPaneLayout(broken('row', 'x'))).toEqual(defaultPaneLayout);
  });

  it('clamps each stored share between 20 and 80 percent', () => {
    const stored = parseStoredPaneLayout(
      JSON.stringify({ tree: { ...defaultSplit, firstPercent: 5 } }),
    );
    expect(splitAt(stored.tree, [])?.firstPercent).toBe(20);
    const wide = parseStoredPaneLayout(
      JSON.stringify({ tree: { ...defaultSplit, firstPercent: 95 } }),
    );
    expect(splitAt(wide.tree, [])?.firstPercent).toBe(80);
  });

  it('keeps a maximized pane and drops an unknown one', () => {
    const stored = (maximized: unknown) =>
      parseStoredPaneLayout(JSON.stringify({ ...defaultPaneLayout, maximized }));
    expect(stored('notes').maximized).toBe('notes');
    expect(stored(7).maximized).toBeNull();
  });
});

describe('layoutAfterDrop', () => {
  it('splits the target pane in a row with the dragged pane on its right', () => {
    expect(layoutAfterDrop(cardNotesAndTerminal, 'notes', 'terminal', 'right').tree).toEqual({
      direction: 'row',
      firstPercent: 40,
      first: 'card',
      second: { direction: 'row', firstPercent: 50, first: 'terminal', second: 'notes' },
    });
  });

  it('splits the target pane in a row with the dragged pane on its left', () => {
    expect(layoutAfterDrop(cardNotesAndTerminal, 'notes', 'terminal', 'left').tree).toMatchObject({
      second: { direction: 'row', first: 'notes', second: 'terminal' },
    });
  });

  it('splits the target pane in a column with the dragged pane on top', () => {
    expect(layoutAfterDrop(cardNotesAndTerminal, 'card', 'terminal', 'top').tree).toMatchObject({
      first: 'notes',
      second: { direction: 'column', first: 'card', second: 'terminal' },
    });
  });

  it('splits the target pane in a column with the dragged pane below', () => {
    expect(layoutAfterDrop(cardNotesAndTerminal, 'terminal', 'notes', 'bottom').tree).toEqual({
      direction: 'column',
      firstPercent: 70,
      first: 'card',
      second: { direction: 'column', firstPercent: 50, first: 'notes', second: 'terminal' },
    });
  });

  it('leaves the layout alone when a pane is dropped on itself', () => {
    expect(layoutAfterDrop(defaultPaneLayout, 'card', 'card', 'left')).toBe(defaultPaneLayout);
  });

  it('shows every pane after a drop', () => {
    const maximized: PaneLayout = { ...defaultPaneLayout, maximized: 'card' };
    expect(layoutAfterDrop(maximized, 'terminal', 'card', 'top').maximized).toBeNull();
  });
});

describe('layoutAfterDock', () => {
  it('puts the pane along the chosen side of the whole board', () => {
    expect(layoutAfterDock(cardNotesAndTerminal, 'terminal', 'bottom').tree).toEqual({
      direction: 'column',
      firstPercent: 50,
      first: { direction: 'column', firstPercent: 70, first: 'card', second: 'notes' },
      second: 'terminal',
    });
    expect(layoutAfterDock(cardNotesAndTerminal, 'notes', 'left').tree).toEqual({
      direction: 'row',
      firstPercent: 50,
      first: 'notes',
      second: { direction: 'row', firstPercent: 40, first: 'card', second: 'terminal' },
    });
  });
});

describe('dropSideOf', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 };

  it('picks the edge nearest to the pointer', () => {
    expect(dropSideOf(rect, { x: 110, y: 150 })).toBe('left');
    expect(dropSideOf(rect, { x: 490, y: 150 })).toBe('right');
    expect(dropSideOf(rect, { x: 300, y: 55 })).toBe('top');
    expect(dropSideOf(rect, { x: 300, y: 245 })).toBe('bottom');
  });

  it('measures the distance relative to the size of the pane', () => {
    expect(dropSideOf(rect, { x: 160, y: 70 })).toBe('top');
    expect(dropSideOf(rect, { x: 140, y: 120 })).toBe('left');
  });
});

describe('resizedLayout', () => {
  it('sets the share of the first side of the split at the path', () => {
    const resized = resizedLayout(defaultPaneLayout, ['first'], 55);
    expect(splitAt(resized.tree, ['first'])?.firstPercent).toBe(55);
    expect(splitAt(resized.tree, [])?.firstPercent).toBe(40);
  });

  it('clamps the share between 20 and 80 percent', () => {
    expect(splitAt(resizedLayout(defaultPaneLayout, [], 3).tree, [])?.firstPercent).toBe(20);
    expect(splitAt(resizedLayout(defaultPaneLayout, [], 99).tree, [])?.firstPercent).toBe(80);
  });
});

describe('splitReset', () => {
  it('gives a split of the default layout its default share back', () => {
    const resized = resizedLayout(resizedLayout(defaultPaneLayout, [], 65), ['first'], 30);
    const reset = splitReset(
      splitReset(resized, [], defaultPaneLayout),
      ['first'],
      defaultPaneLayout,
    );
    expect(reset).toEqual(defaultPaneLayout);
  });

  it('halves a split the default layout does not have', () => {
    const resized = resizedLayout(terminalOnTop, ['second'], 70);
    expect(
      splitAt(splitReset(resized, ['second'], defaultPaneLayout).tree, ['second'])?.firstPercent,
    ).toBe(50);
  });
});

describe('regions', () => {
  it('places each pane by the shares of the splits above it', () => {
    const regions = paneRegionsOf(defaultPaneLayout.tree);
    expect(regions.get('card')).toEqual({ left: 0, top: 0, width: 40, height: 70 });
    expect(regions.get('notes')).toEqual({ left: 0, top: 70, width: 20, height: 30 });
    expect(regions.get('files')).toEqual({ left: 20, top: 70, width: 20, height: 30 });
    expect(regions.get('terminal')).toEqual({ left: 40, top: 0, width: 60, height: 100 });
  });

  it('lists each split with its path and the region it divides', () => {
    expect(
      splitRegionsOf(defaultPaneLayout.tree).map(({ path, region }) => ({ path, region })),
    ).toEqual([
      { path: [], region: { left: 0, top: 0, width: 100, height: 100 } },
      { path: ['first'], region: { left: 0, top: 0, width: 40, height: 100 } },
      { path: ['first', 'second'], region: { left: 0, top: 70, width: 40, height: 30 } },
    ]);
  });
});

describe('stackedTree', () => {
  it('turns every split into a column and keeps the order and shares', () => {
    expect(stackedTree(defaultPaneLayout.tree)).toEqual({
      direction: 'column',
      firstPercent: 40,
      first: {
        direction: 'column',
        firstPercent: 70,
        first: 'card',
        second: { ...notesBesideFiles, direction: 'column' },
      },
      second: 'terminal',
    });
  });
});

describe('phonePaneLayout', () => {
  it('shows only the chosen pane, whatever the stored layout', () => {
    expect(phonePaneLayout(defaultPaneLayout, 'notes')).toEqual({
      ...defaultPaneLayout,
      maximized: 'notes',
    });
    expect(phonePaneLayout({ ...terminalOnTop, maximized: 'terminal' }, 'card').maximized).toBe(
      'card',
    );
  });
});

describe('phone panes per card', () => {
  it('shows the card first for a card with no remembered choice', () => {
    expect(phonePaneOf(parsePhonePanes(null), 4)).toBe('card');
  });

  it('remembers the notes pane of a card', () => {
    expect(phonePaneOf(withPhonePane([], 4, 'notes'), 4)).toBe('notes');
  });

  it('remembers the pane of each card on its own', () => {
    const panes = withPhonePane(withPhonePane(parsePhonePanes(null), 4, 'terminal'), 5, 'card');
    expect(phonePaneOf(panes, 4)).toBe('terminal');
    expect(phonePaneOf(panes, 5)).toBe('card');
  });

  it('reads back what it stored and drops anything that is not a card and a pane', () => {
    expect(
      parsePhonePanes(
        '[[4,"terminal","user"],[5,"sideways","user"],["x","card","entry"],[6,"card","x"],7]',
      ),
    ).toEqual([[4, 'terminal', 'user']]);
    expect(parsePhonePanes('not json')).toEqual([]);
    expect(parsePhonePanes('{"4":"card"}')).toEqual([]);
  });

  it('keeps only the most recent 100 cards', () => {
    let panes = parsePhonePanes(null);
    for (let cardId = 1; cardId <= 105; cardId += 1)
      panes = withPhonePane(panes, cardId, 'terminal');
    expect(panes).toHaveLength(100);
    expect(phonePaneOf(panes, 105)).toBe('terminal');
    expect(phonePaneOf(panes, 1)).toBe('card');
  });
});

describe('withEntryPane', () => {
  it('sets the pane a way of opening a card asks for when the user never chose one', () => {
    expect(phonePaneOf(withEntryPane([], 4, 'terminal'), 4)).toBe('terminal');
    expect(phonePaneOf(withEntryPane(withEntryPane([], 4, 'terminal'), 4, 'card'), 4)).toBe('card');
  });

  it('never overwrites a pane the user chose for that card', () => {
    const chosen = withPhonePane([], 4, 'card');
    expect(phonePaneOf(withEntryPane(chosen, 4, 'terminal'), 4)).toBe('card');
  });

  it('lets the user overwrite a pane a way of opening set', () => {
    expect(phonePaneOf(withPhonePane(withEntryPane([], 4, 'terminal'), 4, 'card'), 4)).toBe('card');
  });
});

describe('a layout whose panes are not all shown', () => {
  const layout = {
    tree: { direction: 'row', firstPercent: 40, first: 'a', second: 'b' },
    maximized: 'b',
  } as const;

  it('gives the whole place to the shown pane and forgets a hidden maximized one', () => {
    expect(layoutOfShown<'a' | 'b'>(layout, ['a'])).toEqual({ tree: 'a', maximized: null });
  });

  it('gets the hidden pane back on the right', () => {
    expect(layoutWithHidden<'a' | 'b'>({ tree: 'a', maximized: null }, ['a', 'b']).tree).toEqual({
      direction: 'row',
      firstPercent: 50,
      first: 'a',
      second: 'b',
    });
  });

  it('is stored and read back, and a stored layout without a pane is refused', () => {
    expect(parseLayoutOf<'a' | 'b'>(JSON.stringify(layout), layout)).toEqual(layout);
    expect(parseLayoutOf<'a' | 'b'>('{"tree":"a","maximized":null}', layout)).toBe(layout);
  });
});
