import { describe, expect, it } from 'vitest';
import { emptyTabs, parseStoredTabs, tabsReducer } from '../src/workbench/tabs.ts';

describe('tabsReducer', () => {
  it('opens a card at the end and activates it', () => {
    const state = tabsReducer(tabsReducer(emptyTabs, { type: 'open', cardId: 1 }), {
      type: 'open',
      cardId: 2,
    });
    expect(state).toEqual({ open: [1, 2], active: 2 });
  });

  it('keeps one tab when the same card is opened twice and activates it', () => {
    let state = tabsReducer(emptyTabs, { type: 'open', cardId: 1 });
    state = tabsReducer(state, { type: 'open', cardId: 2 });
    state = tabsReducer(state, { type: 'open', cardId: 1 });
    expect(state).toEqual({ open: [1, 2], active: 1 });
  });

  it('returns the same state when opening the active tab', () => {
    const state = { open: [1, 2], active: 2 };
    expect(tabsReducer(state, { type: 'open', cardId: 2 })).toBe(state);
  });

  it('adds a card at the end without taking the active tab', () => {
    expect(tabsReducer({ open: [1], active: 1 }, { type: 'add', cardId: 2 })).toEqual({
      open: [1, 2],
      active: 1,
    });
  });

  it('activates an added card when no tab is active', () => {
    expect(tabsReducer(emptyTabs, { type: 'add', cardId: 2 })).toEqual({ open: [2], active: 2 });
  });

  it('returns the same state when adding a card that is already open', () => {
    const state = { open: [1, 2], active: 2 };
    expect(tabsReducer(state, { type: 'add', cardId: 1 })).toBe(state);
  });

  it('activates the right neighbour when the active tab is closed', () => {
    const state = tabsReducer({ open: [1, 2, 3], active: 2 }, { type: 'close', cardId: 2 });
    expect(state).toEqual({ open: [1, 3], active: 3 });
  });

  it('activates the left neighbour when the last active tab is closed', () => {
    const state = tabsReducer({ open: [1, 2, 3], active: 3 }, { type: 'close', cardId: 3 });
    expect(state).toEqual({ open: [1, 2], active: 2 });
  });

  it('clears the active tab when the only tab is closed', () => {
    expect(tabsReducer({ open: [1], active: 1 }, { type: 'close', cardId: 1 })).toEqual(emptyTabs);
  });

  it('keeps the active tab when another tab is closed', () => {
    const state = tabsReducer({ open: [1, 2, 3], active: 3 }, { type: 'close', cardId: 1 });
    expect(state).toEqual({ open: [2, 3], active: 3 });
  });

  it('ignores closing a card that is not open', () => {
    const state = { open: [1], active: 1 };
    expect(tabsReducer(state, { type: 'close', cardId: 9 })).toBe(state);
  });

  it('moves a tab to another place in the order, keeping the active tab', () => {
    const state = { open: [1, 2, 3, 4], active: 2 };
    expect(tabsReducer(state, { type: 'move', cardId: 1, toIndex: 2 })).toEqual({
      open: [2, 3, 1, 4],
      active: 2,
    });
    expect(tabsReducer(state, { type: 'move', cardId: 4, toIndex: 0 })).toEqual({
      open: [4, 1, 2, 3],
      active: 2,
    });
  });

  it('keeps a tab moved past either end at that end', () => {
    const state = { open: [1, 2, 3], active: 1 };
    expect(tabsReducer(state, { type: 'move', cardId: 1, toIndex: 9 }).open).toEqual([2, 3, 1]);
    expect(tabsReducer(state, { type: 'move', cardId: 3, toIndex: -2 }).open).toEqual([3, 1, 2]);
  });

  it('returns the same state when a move changes nothing', () => {
    const state = { open: [1, 2, 3], active: 1 };
    expect(tabsReducer(state, { type: 'move', cardId: 2, toIndex: 1 })).toBe(state);
    expect(tabsReducer(state, { type: 'move', cardId: 9, toIndex: 0 })).toBe(state);
  });
});

describe('parseStoredTabs', () => {
  it('restores a valid state', () => {
    expect(parseStoredTabs('{"open":[4,7],"active":4}')).toEqual({ open: [4, 7], active: 4 });
  });

  it('returns empty tabs for missing, invalid or wrongly shaped input', () => {
    expect(parseStoredTabs(null)).toEqual(emptyTabs);
    expect(parseStoredTabs('not json')).toEqual(emptyTabs);
    expect(parseStoredTabs('null')).toEqual(emptyTabs);
    expect(parseStoredTabs('42')).toEqual(emptyTabs);
    expect(parseStoredTabs('{"open":"1,2"}')).toEqual(emptyTabs);
  });

  it('drops ids that are not positive integers and duplicates', () => {
    const parsed = parseStoredTabs('{"open":[3,0,-1,2.5,"4",null,3,5],"active":5}');
    expect(parsed).toEqual({ open: [3, 5], active: 5 });
  });

  it('falls back to the last open tab when the active one is not open', () => {
    expect(parseStoredTabs('{"open":[1,2],"active":9}')).toEqual({ open: [1, 2], active: 2 });
    expect(parseStoredTabs('{"open":[1,2]}')).toEqual({ open: [1, 2], active: 2 });
  });

  it('has no active tab when nothing is open', () => {
    expect(parseStoredTabs('{"open":[],"active":3}')).toEqual(emptyTabs);
  });
});
