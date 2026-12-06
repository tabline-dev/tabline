import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { spaceKeyOf } from '../src/workbench/tabs.ts';
import { cardIdFromHash, useTabs } from '../src/workbench/use-tabs.ts';
import type { ViewName } from '../src/workbench/view.ts';

const storedTabs = () => JSON.parse(localStorage.getItem('tracker.tabs') ?? 'null') as unknown;

describe('cardIdFromHash', () => {
  it('reads the card from the address', () => {
    expect(cardIdFromHash('#card/12')).toBe(12);
  });

  it.each(['', '#', '#card/', '#card/0', '#card/1x', '#cards/1'])('ignores %j', (hash) => {
    expect(cardIdFromHash(hash)).toBeNull();
  });
});

describe('useTabs', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/board?x=1');
  });

  it('starts with no tabs when nothing is stored and the address names no card', () => {
    const { result } = renderHook(() => useTabs());
    expect(result.current.tabs).toEqual({ open: [], active: null });
  });

  it('restores the stored tabs', () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [3, 4], active: 3 }));
    const { result } = renderHook(() => useTabs());
    expect(result.current.tabs).toEqual({ open: [3, 4], active: 3 });
  });

  it('opens and activates the card named by the address on load, after the stored tabs', () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [3, 4], active: 3 }));
    window.history.replaceState(null, '', '/board?x=1#card/9');
    const { result } = renderHook(() => useTabs());
    expect(result.current.tabs).toEqual({ open: [3, 4, 9], active: 9 });
  });

  it('writes the tabs to storage on every change', () => {
    const { result } = renderHook(() => useTabs());
    act(() => {
      result.current.openCard(7);
    });
    expect(storedTabs()).toEqual({ open: [7], activeBySpace: { all: 7 } });
    act(() => {
      result.current.openCard(8);
    });
    expect(storedTabs()).toEqual({ open: [7, 8], activeBySpace: { all: 8 } });
    act(() => {
      result.current.closeCard(7);
    });
    expect(storedTabs()).toEqual({ open: [8], activeBySpace: { all: 8 } });
  });

  it('marks only the cards the user opened, not restored or added ones', () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [3], active: 3 }));
    const { result } = renderHook(() => useTabs());
    act(() => {
      result.current.addCard(4);
      result.current.openCard(5);
    });
    expect(result.current.openedByUser).toEqual(new Set([5]));
    act(() => {
      result.current.openCard(3);
    });
    expect(result.current.openedByUser).toEqual(new Set([5, 3]));
  });

  it('forgets that the user opened a card once its tab closes', () => {
    const { result } = renderHook(() => useTabs());
    act(() => {
      result.current.openCard(5);
    });
    act(() => {
      result.current.closeCard(5);
    });
    act(() => {
      result.current.addCard(5);
    });
    expect(result.current.openedByUser).toEqual(new Set());
  });

  it('mirrors the active card into the address without adding history entries', () => {
    const { result } = renderHook(() => useTabs());
    const lengthBefore = window.history.length;
    act(() => {
      result.current.openCard(7);
    });
    expect(window.location.hash).toBe('#card/7');
    act(() => {
      result.current.openCard(8);
    });
    expect(window.location.hash).toBe('#card/8');
    expect(window.history.length).toBe(lengthBefore);
    expect(window.location.pathname + window.location.search).toBe('/board?x=1');
  });

  it('removes the card from the address when the last tab closes', () => {
    const { result } = renderHook(() => useTabs());
    act(() => {
      result.current.openCard(7);
    });
    act(() => {
      result.current.closeCard(7);
    });
    expect(window.location.href.endsWith('/board?x=1')).toBe(true);
  });

  it('opens the card when the user puts it in the address', () => {
    const { result } = renderHook(() => useTabs());
    act(() => {
      result.current.openCard(7);
    });
    act(() => {
      window.history.pushState(null, '', '/board?x=1#card/9');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current.tabs).toEqual({ open: [7, 9], active: 9 });
  });

  it('keeps the tabs when the address changes to something that names no card', () => {
    const { result } = renderHook(() => useTabs());
    act(() => {
      result.current.openCard(7);
    });
    act(() => {
      window.history.pushState(null, '', '/board?x=1#elsewhere');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current.tabs).toEqual({ open: [7], active: 7 });
  });
});

describe('useTabs in a space', () => {
  const inSpace =
    (...cardIds: number[]) =>
    (cardId: number) =>
      cardIds.includes(cardId);
  const workTabs = inSpace(1, 3);
  const homeTabs = inSpace(2, 4);

  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/board');
  });

  it('shows only the tabs of the space, keeping the others open for when it is left', () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [1, 2, 3, 4], active: 2 }));
    const { result, rerender } = renderHook(
      ({ spaceKey, isShown }) => useTabs('sessions', { spaceKey, isShown }),
      {
        initialProps: { spaceKey: spaceKeyOf(1), isShown: workTabs },
      },
    );
    expect(result.current.tabs).toEqual({ open: [1, 3], active: 1 });
    rerender({ spaceKey: spaceKeyOf(null), isShown: () => true });
    expect(result.current.tabs).toEqual({ open: [1, 2, 3, 4], active: 2 });
  });

  it('remembers the active tab of each space and stores it', () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [1, 2, 3, 4], active: 2 }));
    const { result, rerender } = renderHook(
      ({ spaceKey, isShown }) => useTabs('sessions', { spaceKey, isShown }),
      {
        initialProps: { spaceKey: spaceKeyOf(1), isShown: workTabs },
      },
    );
    act(() => {
      result.current.openCard(3);
    });
    rerender({ spaceKey: spaceKeyOf(2), isShown: homeTabs });
    act(() => {
      result.current.openCard(4);
    });
    expect(window.location.hash).toBe('#card/4');
    rerender({ spaceKey: spaceKeyOf(1), isShown: workTabs });
    expect(result.current.tabs).toEqual({ open: [1, 3], active: 3 });
    expect(window.location.hash).toBe('#card/3');
    expect(storedTabs()).toEqual({ open: [1, 2, 3, 4], activeBySpace: { all: 2, 1: 3, 2: 4 } });
  });

  it('opens a card in the space it is named for', () => {
    const { result } = renderHook(() =>
      useTabs('sessions', { spaceKey: spaceKeyOf(1), isShown: workTabs }),
    );
    act(() => {
      result.current.openCard(2, spaceKeyOf(2));
    });
    expect(result.current.tabs).toEqual({ open: [], active: null });
    expect(storedTabs()).toEqual({ open: [2], activeBySpace: { 2: 2 } });
  });

  it('lists every open card, shown or hidden', () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [1, 2, 3], active: 1 }));
    const { result } = renderHook(() =>
      useTabs('sessions', { spaceKey: spaceKeyOf(1), isShown: workTabs }),
    );
    expect(result.current.openCardIds).toEqual([1, 2, 3]);
  });

  it('keeps the shown tabs the same between renders while nothing changes', () => {
    const { result, rerender } = renderHook(() =>
      useTabs('sessions', { spaceKey: spaceKeyOf(1), isShown: workTabs }),
    );
    const before = result.current.tabs;
    rerender();
    expect(result.current.tabs).toBe(before);
  });

  it('forgets the active tabs of spaces that are gone', () => {
    localStorage.setItem(
      'tracker.tabs',
      JSON.stringify({ open: [1, 2], activeBySpace: { all: 1, 1: 1, 2: 2 } }),
    );
    const { result } = renderHook(() => useTabs());
    act(() => {
      result.current.keepSpaces([spaceKeyOf(1)]);
    });
    expect(storedTabs()).toEqual({ open: [1, 2], activeBySpace: { all: 1, 1: 1 } });
  });

  it('leaves a card put in the address to its caller when it does not follow the address', () => {
    const { result } = renderHook(() => useTabs('sessions', { followsAddress: false }));
    act(() => {
      window.history.pushState(null, '', '/board#card/2');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current.openCardIds).toEqual([]);
  });

  it('closes and moves tabs among the shown ones', () => {
    localStorage.setItem(
      'tracker.tabs',
      JSON.stringify({ open: [1, 2, 3, 4], activeBySpace: { 1: 1 } }),
    );
    const { result } = renderHook(() =>
      useTabs('sessions', { spaceKey: spaceKeyOf(1), isShown: workTabs }),
    );
    act(() => {
      result.current.moveCard(3, 0);
    });
    expect(storedTabs()).toEqual({ open: [3, 1, 2, 4], activeBySpace: { 1: 1 } });
    act(() => {
      result.current.closeCard(1);
    });
    expect(result.current.tabs).toEqual({ open: [3], active: 3 });
  });
});

describe('useTabs in another view', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/board');
  });

  it('puts the view in the address instead of the active card', () => {
    const { result, rerender } = renderHook(({ view }) => useTabs(view), {
      initialProps: { view: 'dashboard' as ViewName },
    });
    act(() => {
      result.current.openCard(7);
    });
    expect(window.location.hash).toBe('#dashboard');
    rerender({ view: 'sessions' });
    expect(window.location.hash).toBe('#card/7');
    rerender({ view: 'settings' });
    expect(window.location.hash).toBe('#settings');
  });

  it('keeps the view named in the address on load', () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [3], active: 3 }));
    window.history.replaceState(null, '', '/board#dashboard');
    const { result } = renderHook(() => useTabs('dashboard'));
    expect(result.current.tabs).toEqual({ open: [3], active: 3 });
    expect(window.location.hash).toBe('#dashboard');
  });

  it('leaves an address that has just named another view when a tab opens before the view follows it', () => {
    const { result, rerender } = renderHook(({ view }) => useTabs(view), {
      initialProps: { view: 'sessions' as ViewName },
    });
    window.history.replaceState(null, '', '/board#remote/telegram');
    act(() => {
      result.current.openCard(7);
    });
    expect(window.location.hash).toBe('#remote/telegram');
    rerender({ view: 'remote' });
    expect(window.location.hash).toBe('#remote/telegram');
    rerender({ view: 'sessions' });
    expect(window.location.hash).toBe('#card/7');
  });
});
