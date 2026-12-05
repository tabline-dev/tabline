import { describe, expect, it } from 'vitest';
import {
  emptyTabs,
  everySpaceKey,
  parseStoredTabs,
  shownTabsOf,
  spaceKeyOf,
  type TabsState,
  tabsReducer,
} from '../src/workbench/tabs.ts';

const all = everySpaceKey;
const work = spaceKeyOf(1);
const home = spaceKeyOf(2);
const everyTab = () => true;
const among =
  (...cardIds: number[]) =>
  (cardId: number) =>
    cardIds.includes(cardId);

describe('spaceKeyOf', () => {
  it('names every space apart from all projects', () => {
    expect(spaceKeyOf(null)).toBe(everySpaceKey);
    expect(new Set([spaceKeyOf(null), spaceKeyOf(1), spaceKeyOf(2)]).size).toBe(3);
  });
});

describe('tabsReducer', () => {
  it('opens a card at the end and activates it in the given space', () => {
    let state = tabsReducer(emptyTabs, { type: 'open', cardId: 1, spaceKey: all });
    state = tabsReducer(state, { type: 'open', cardId: 2, spaceKey: work });
    expect(state).toEqual({ open: [1, 2], activeBySpace: { [all]: 1, [work]: 2 } });
  });

  it('keeps one tab when the same card is opened twice and activates it', () => {
    let state = tabsReducer(emptyTabs, { type: 'open', cardId: 1, spaceKey: all });
    state = tabsReducer(state, { type: 'open', cardId: 2, spaceKey: all });
    state = tabsReducer(state, { type: 'open', cardId: 1, spaceKey: all });
    expect(state).toEqual({ open: [1, 2], activeBySpace: { [all]: 1 } });
  });

  it('returns the same state when opening the active tab', () => {
    const state: TabsState = { open: [1, 2], activeBySpace: { [all]: 2 } };
    expect(tabsReducer(state, { type: 'open', cardId: 2, spaceKey: all })).toBe(state);
  });

  it('adds a card at the end without taking the active tab of any space', () => {
    const state: TabsState = { open: [1], activeBySpace: { [all]: 1 } };
    expect(tabsReducer(state, { type: 'add', cardId: 2 })).toEqual({
      open: [1, 2],
      activeBySpace: { [all]: 1 },
    });
  });

  it('returns the same state when adding a card that is already open', () => {
    const state: TabsState = { open: [1, 2], activeBySpace: { [all]: 2 } };
    expect(tabsReducer(state, { type: 'add', cardId: 1 })).toBe(state);
  });

  it('activates the right shown neighbour when the active tab is closed', () => {
    const state: TabsState = { open: [1, 2, 3, 4], activeBySpace: { [work]: 2 } };
    expect(
      tabsReducer(state, { type: 'close', cardId: 2, spaceKey: work, shown: [1, 2, 4] }),
    ).toEqual({ open: [1, 3, 4], activeBySpace: { [work]: 4 } });
  });

  it('activates the left shown neighbour when the last shown active tab is closed', () => {
    const state: TabsState = { open: [1, 2, 3], activeBySpace: { [work]: 2 } };
    expect(tabsReducer(state, { type: 'close', cardId: 2, spaceKey: work, shown: [1, 2] })).toEqual(
      { open: [1, 3], activeBySpace: { [work]: 1 } },
    );
  });

  it('moves to a neighbour when the first shown tab, active by default, is closed', () => {
    const state: TabsState = { open: [1, 2, 3], activeBySpace: {} };
    expect(
      tabsReducer(state, { type: 'close', cardId: 1, spaceKey: all, shown: [1, 2, 3] }),
    ).toEqual({ open: [2, 3], activeBySpace: { [all]: 2 } });
  });

  it('forgets the closed tab in every space that remembered it', () => {
    const state: TabsState = { open: [1, 2], activeBySpace: { [all]: 1, [work]: 1, [home]: 2 } };
    expect(tabsReducer(state, { type: 'close', cardId: 1, spaceKey: home, shown: [2] })).toEqual({
      open: [2],
      activeBySpace: { [home]: 2 },
    });
  });

  it('clears the active tab when the only shown tab is closed', () => {
    const state: TabsState = { open: [1, 2], activeBySpace: { [work]: 1 } };
    expect(tabsReducer(state, { type: 'close', cardId: 1, spaceKey: work, shown: [1] })).toEqual({
      open: [2],
      activeBySpace: {},
    });
  });

  it('keeps the active tab when another tab is closed', () => {
    const state: TabsState = { open: [1, 2, 3], activeBySpace: { [all]: 3 } };
    expect(
      tabsReducer(state, { type: 'close', cardId: 1, spaceKey: all, shown: [1, 2, 3] }),
    ).toEqual({ open: [2, 3], activeBySpace: { [all]: 3 } });
  });

  it('ignores closing a card that is not open', () => {
    const state: TabsState = { open: [1], activeBySpace: { [all]: 1 } };
    expect(tabsReducer(state, { type: 'close', cardId: 9, spaceKey: all, shown: [1] })).toBe(state);
  });

  it('moves a tab to another place in the order, keeping the active tab', () => {
    const state: TabsState = { open: [1, 2, 3, 4], activeBySpace: { [all]: 2 } };
    const shown = [1, 2, 3, 4];
    expect(
      tabsReducer(state, { type: 'move', cardId: 1, toIndex: 2, spaceKey: all, shown }),
    ).toEqual({
      open: [2, 3, 1, 4],
      activeBySpace: { [all]: 2 },
    });
    expect(
      tabsReducer(state, { type: 'move', cardId: 4, toIndex: 0, spaceKey: all, shown }).open,
    ).toEqual([4, 1, 2, 3]);
  });

  it('keeps a tab moved past either end at that end', () => {
    const state: TabsState = { open: [1, 2, 3], activeBySpace: {} };
    const shown = [1, 2, 3];
    expect(
      tabsReducer(state, { type: 'move', cardId: 1, toIndex: 9, spaceKey: all, shown }).open,
    ).toEqual([2, 3, 1]);
    expect(
      tabsReducer(state, { type: 'move', cardId: 3, toIndex: -2, spaceKey: all, shown }).open,
    ).toEqual([3, 1, 2]);
  });

  it('moves a tab among the shown tabs, keeping hidden tabs in their places', () => {
    const state: TabsState = { open: [1, 5, 2, 6, 3], activeBySpace: {} };
    const shown = [1, 2, 3];
    expect(
      tabsReducer(state, { type: 'move', cardId: 1, toIndex: 1, spaceKey: all, shown }).open,
    ).toEqual([5, 2, 1, 6, 3]);
    expect(
      tabsReducer(state, { type: 'move', cardId: 1, toIndex: 2, spaceKey: all, shown }).open,
    ).toEqual([5, 2, 6, 3, 1]);
    expect(
      tabsReducer(state, { type: 'move', cardId: 3, toIndex: 0, spaceKey: all, shown }).open,
    ).toEqual([3, 1, 5, 2, 6]);
  });

  it('keeps the active tab of a space that remembered none when it is moved', () => {
    const state: TabsState = { open: [4, 3, 1], activeBySpace: {} };
    const moved = tabsReducer(state, {
      type: 'move',
      cardId: 4,
      toIndex: 1,
      spaceKey: work,
      shown: [4, 3, 1],
    });
    expect(moved).toEqual({ open: [3, 4, 1], activeBySpace: { [work]: 4 } });
    expect(shownTabsOf(moved, work, everyTab).active).toBe(4);
  });

  it('keeps the active tab of a space that remembered none when another tab is moved', () => {
    const state: TabsState = { open: [4, 3, 1], activeBySpace: {} };
    expect(
      tabsReducer(state, { type: 'move', cardId: 1, toIndex: 0, spaceKey: work, shown: [4, 3, 1] }),
    ).toEqual({ open: [1, 4, 3], activeBySpace: { [work]: 4 } });
  });

  it('forgets the active tabs of spaces that no longer exist', () => {
    const state: TabsState = { open: [1, 2], activeBySpace: { [all]: 1, [work]: 1, [home]: 2 } };
    expect(tabsReducer(state, { type: 'keep-spaces', spaceKeys: [work] })).toEqual({
      open: [1, 2],
      activeBySpace: { [all]: 1, [work]: 1 },
    });
    expect(tabsReducer(state, { type: 'keep-spaces', spaceKeys: [work, home] })).toBe(state);
  });

  it('returns the same state when a move changes nothing', () => {
    const state: TabsState = { open: [1, 2, 3], activeBySpace: {} };
    const shown = [1, 2, 3];
    expect(tabsReducer(state, { type: 'move', cardId: 2, toIndex: 1, spaceKey: all, shown })).toBe(
      state,
    );
    expect(tabsReducer(state, { type: 'move', cardId: 9, toIndex: 0, spaceKey: all, shown })).toBe(
      state,
    );
  });
});

describe('shownTabsOf', () => {
  const state: TabsState = { open: [1, 2, 3, 4], activeBySpace: { [all]: 4, [work]: 3 } };

  it('shows every tab, in order, with the active tab of all projects', () => {
    expect(shownTabsOf(state, all, everyTab)).toEqual({ open: [1, 2, 3, 4], active: 4 });
  });

  it('shows only the tabs of the chosen space with the tab last active there', () => {
    expect(shownTabsOf(state, work, among(1, 3))).toEqual({ open: [1, 3], active: 3 });
  });

  it('activates the first shown tab when the space remembers none of its tabs', () => {
    expect(shownTabsOf(state, home, among(2, 4))).toEqual({ open: [2, 4], active: 2 });
    expect(shownTabsOf(state, work, among(2, 4))).toEqual({ open: [2, 4], active: 2 });
  });

  it('has no active tab when the space has no open tabs', () => {
    expect(shownTabsOf(state, home, () => false)).toEqual({ open: [], active: null });
  });
});

describe('parseStoredTabs', () => {
  it('restores a valid state', () => {
    expect(parseStoredTabs('{"open":[4,7],"activeBySpace":{"all":4,"2":7}}')).toEqual({
      open: [4, 7],
      activeBySpace: { [all]: 4, [home]: 7 },
    });
  });

  it('reads the active tab stored before spaces kept their own as the one of all projects', () => {
    expect(parseStoredTabs('{"open":[4,7],"active":7}')).toEqual({
      open: [4, 7],
      activeBySpace: { [all]: 7 },
    });
  });

  it('returns empty tabs for missing, invalid or wrongly shaped input', () => {
    expect(parseStoredTabs(null)).toEqual(emptyTabs);
    expect(parseStoredTabs('not json')).toEqual(emptyTabs);
    expect(parseStoredTabs('null')).toEqual(emptyTabs);
    expect(parseStoredTabs('42')).toEqual(emptyTabs);
    expect(parseStoredTabs('{"open":"1,2"}')).toEqual(emptyTabs);
  });

  it('drops ids that are not positive integers and duplicates', () => {
    const parsed = parseStoredTabs(
      '{"open":[3,0,-1,2.5,"4",null,3,5],"activeBySpace":{"all":5,"1":"3","2":0}}',
    );
    expect(parsed).toEqual({ open: [3, 5], activeBySpace: { [all]: 5 } });
  });

  it('forgets an active tab that is not open', () => {
    expect(parseStoredTabs('{"open":[1,2],"activeBySpace":{"all":9,"1":2}}')).toEqual({
      open: [1, 2],
      activeBySpace: { [work]: 2 },
    });
    expect(parseStoredTabs('{"open":[1,2],"activeBySpace":[1]}')).toEqual({
      open: [1, 2],
      activeBySpace: {},
    });
  });
});
