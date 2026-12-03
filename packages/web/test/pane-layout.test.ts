import { describe, expect, it } from 'vitest';
import {
  cardPercentReset,
  defaultPaneLayout,
  dropSideOf,
  layoutAfterDrop,
  type PaneLayout,
  parsePhonePanes,
  parseStoredPaneLayout,
  phonePaneLayout,
  phonePaneOf,
  resizedLayout,
  withEntryPane,
  withPhonePane,
} from '../src/workbench/pane-layout.ts';

const terminalFirst: PaneLayout = {
  direction: 'column',
  first: 'terminal',
  firstPercent: 70,
  maximized: null,
};

describe('defaultPaneLayout', () => {
  it('puts the card on the left at 40 percent with nothing maximized', () => {
    expect(defaultPaneLayout).toEqual({
      direction: 'row',
      first: 'card',
      firstPercent: 40,
      maximized: null,
    });
  });
});

describe('parseStoredPaneLayout', () => {
  it('falls back to the default without a stored value or with broken JSON', () => {
    expect(parseStoredPaneLayout(null)).toEqual(defaultPaneLayout);
    expect(parseStoredPaneLayout('{oops')).toEqual(defaultPaneLayout);
    expect(parseStoredPaneLayout('[1,2]')).toEqual(defaultPaneLayout);
  });

  it('reads a stored layout back', () => {
    expect(parseStoredPaneLayout(JSON.stringify(terminalFirst))).toEqual(terminalFirst);
  });

  it('replaces each unknown field with its default', () => {
    expect(
      parseStoredPaneLayout(
        JSON.stringify({
          direction: 'diagonal',
          first: 'terminal',
          firstPercent: 'x',
          maximized: 7,
        }),
      ),
    ).toEqual({ direction: 'row', first: 'terminal', firstPercent: 40, maximized: null });
  });

  it('clamps the stored share between 20 and 80 percent', () => {
    expect(parseStoredPaneLayout(JSON.stringify({ firstPercent: 5 })).firstPercent).toBe(20);
    expect(parseStoredPaneLayout(JSON.stringify({ firstPercent: 95 })).firstPercent).toBe(80);
  });

  it('keeps a maximized pane', () => {
    expect(parseStoredPaneLayout(JSON.stringify({ maximized: 'terminal' })).maximized).toBe(
      'terminal',
    );
  });
});

describe('layoutAfterDrop', () => {
  it('places the dragged pane first in a row when dropped on the left', () => {
    expect(layoutAfterDrop(defaultPaneLayout, 'terminal', 'left')).toMatchObject({
      direction: 'row',
      first: 'terminal',
    });
  });

  it('places the dragged pane second in a row when dropped on the right', () => {
    expect(layoutAfterDrop(terminalFirst, 'terminal', 'right')).toMatchObject({
      direction: 'row',
      first: 'card',
    });
  });

  it('places the dragged pane first in a column when dropped on the top', () => {
    expect(layoutAfterDrop(defaultPaneLayout, 'terminal', 'top')).toMatchObject({
      direction: 'column',
      first: 'terminal',
    });
  });

  it('places the dragged pane second in a column when dropped on the bottom', () => {
    expect(layoutAfterDrop(defaultPaneLayout, 'terminal', 'bottom')).toMatchObject({
      direction: 'column',
      first: 'card',
    });
  });

  it('keeps the card pane share when the card moves from first to second', () => {
    const moved = layoutAfterDrop(defaultPaneLayout, 'card', 'bottom');
    expect(moved).toMatchObject({ first: 'terminal', firstPercent: 60 });
  });

  it('keeps the card pane share when it stays first', () => {
    expect(layoutAfterDrop(defaultPaneLayout, 'terminal', 'bottom').firstPercent).toBe(40);
  });

  it('shows both panes after a drop', () => {
    const maximized: PaneLayout = { ...defaultPaneLayout, maximized: 'card' };
    expect(layoutAfterDrop(maximized, 'terminal', 'top').maximized).toBeNull();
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
  it('sets the share of the first pane', () => {
    expect(resizedLayout(defaultPaneLayout, 55).firstPercent).toBe(55);
  });

  it('clamps the share between 20 and 80 percent', () => {
    expect(resizedLayout(defaultPaneLayout, 3).firstPercent).toBe(20);
    expect(resizedLayout(defaultPaneLayout, 99).firstPercent).toBe(80);
  });
});

describe('cardPercentReset', () => {
  it('gives the card pane 40 percent when it comes first', () => {
    expect(cardPercentReset({ ...defaultPaneLayout, firstPercent: 70 }).firstPercent).toBe(40);
  });

  it('gives the card pane 40 percent when it comes second', () => {
    expect(cardPercentReset(terminalFirst).firstPercent).toBe(60);
  });
});

describe('phonePaneLayout', () => {
  it('shows only the chosen pane, stacked, whatever the stored layout', () => {
    expect(phonePaneLayout(defaultPaneLayout, 'terminal')).toEqual({
      ...defaultPaneLayout,
      direction: 'column',
      maximized: 'terminal',
    });
    expect(phonePaneLayout({ ...terminalFirst, maximized: 'terminal' }, 'card').maximized).toBe(
      'card',
    );
  });
});

describe('phone panes per card', () => {
  it('shows the card first for a card with no remembered choice', () => {
    expect(phonePaneOf(parsePhonePanes(null), 4)).toBe('card');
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
