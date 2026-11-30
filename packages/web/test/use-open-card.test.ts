import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cardIdFromHash, useOpenCard } from '../src/use-open-card.ts';

describe('cardIdFromHash', () => {
  it('reads the open card from the address', () => {
    expect(cardIdFromHash('#card/12')).toBe(12);
  });

  it.each(['', '#', '#card/', '#card/0', '#card/1x', '#cards/1'])('ignores %j', (hash) => {
    expect(cardIdFromHash(hash)).toBeNull();
  });
});

describe('useOpenCard', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/board?x=1');
  });

  it('puts the opened card in the address', async () => {
    const { result } = renderHook(() => useOpenCard());
    act(() => {
      result.current[1](7);
    });
    expect(window.location.hash).toBe('#card/7');
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
  });

  it('returns focus to the element that opened the card when it closes', async () => {
    const tile = document.createElement('button');
    document.body.append(tile);
    const { result } = renderHook(() => useOpenCard());
    tile.focus();
    act(() => {
      result.current[1](7);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
    document.body.focus();
    act(() => {
      result.current[1](null);
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(tile);
    });
    tile.remove();
  });

  it('keeps the first opener when the user switches to another card', async () => {
    const first = document.createElement('button');
    const second = document.createElement('button');
    document.body.append(first, second);
    const { result } = renderHook(() => useOpenCard());
    first.focus();
    act(() => {
      result.current[1](7);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
    second.focus();
    act(() => {
      result.current[1](8);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(8);
    });
    act(() => {
      result.current[1](null);
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(first);
    });
    first.remove();
    second.remove();
  });

  it('closes a card opened here by going back, leaving no extra history entry', async () => {
    const { result } = renderHook(() => useOpenCard());
    act(() => {
      result.current[1](7);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
    const lengthWhileOpen = window.history.length;
    act(() => {
      result.current[1](null);
    });
    await waitFor(() => {
      expect(result.current[0]).toBeNull();
    });
    expect(window.history.length).toBe(lengthWhileOpen);
    expect(window.location.href.endsWith('#')).toBe(false);
    expect(window.location.hash).toBe('');
    expect(window.location.pathname + window.location.search).toBe('/board?x=1');
  });

  it('goes back only once when close is asked for again before going back finishes', async () => {
    const { result } = renderHook(() => useOpenCard());
    act(() => {
      result.current[1](7);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
    const goBack = vi.spyOn(window.history, 'back');
    act(() => {
      result.current[1](null);
      result.current[1](null);
    });
    await waitFor(() => {
      expect(result.current[0]).toBeNull();
    });
    expect(goBack).toHaveBeenCalledTimes(1);
    goBack.mockRestore();
  });

  it('closes a card that was already in the address without adding an entry', () => {
    window.history.replaceState(null, '', '/board?x=1#card/7');
    const lengthBefore = window.history.length;
    const { result } = renderHook(() => useOpenCard());
    expect(result.current[0]).toBe(7);
    act(() => {
      result.current[1](null);
    });
    expect(result.current[0]).toBeNull();
    expect(window.history.length).toBe(lengthBefore);
    expect(window.location.href.endsWith('/board?x=1')).toBe(true);
  });

  it('switching to another card replaces the entry instead of stacking one', async () => {
    const { result } = renderHook(() => useOpenCard());
    act(() => {
      result.current[1](7);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
    const lengthWhileOpen = window.history.length;
    act(() => {
      result.current[1](8);
    });
    expect(result.current[0]).toBe(8);
    expect(window.history.length).toBe(lengthWhileOpen);
    expect(window.location.hash).toBe('#card/8');
  });

  it('focuses the tile of the card when the opener did not take focus', async () => {
    const tile = document.createElement('button');
    tile.dataset['cardId'] = '7';
    document.body.append(tile);
    const { result } = renderHook(() => useOpenCard());
    (document.activeElement as HTMLElement).blur();
    act(() => {
      result.current[1](7);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
    act(() => {
      result.current[1](null);
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(tile);
    });
    tile.remove();
  });

  it('does not refocus an old opener the next time a card opens from the address', async () => {
    const tile = document.createElement('button');
    document.body.append(tile);
    const { result } = renderHook(() => useOpenCard());
    tile.focus();
    act(() => {
      result.current[1](7);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
    act(() => {
      result.current[1](null);
    });
    await waitFor(() => {
      expect(result.current[0]).toBeNull();
    });
    tile.blur();
    act(() => {
      window.history.pushState(null, '', '/board?x=1#card/9');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    act(() => {
      window.history.replaceState(null, '', '/board?x=1');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(document.activeElement).not.toBe(tile);
    tile.remove();
  });

  it('closes without going back after the user edits the address themselves', async () => {
    const { result } = renderHook(() => useOpenCard());
    act(() => {
      result.current[1](7);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
    act(() => {
      window.history.pushState(null, '', '/board?x=1#card/9');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current[0]).toBe(9);
    const goBack = vi.spyOn(window.history, 'back');
    act(() => {
      result.current[1](null);
    });
    expect(goBack).not.toHaveBeenCalled();
    expect(result.current[0]).toBeNull();
    expect(window.location.hash).toBe('');
    goBack.mockRestore();
  });

  it('still closes when the user navigates before our own going back finishes', async () => {
    const { result } = renderHook(() => useOpenCard());
    act(() => {
      result.current[1](7);
    });
    await waitFor(() => {
      expect(result.current[0]).toBe(7);
    });
    const goBack = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    act(() => {
      result.current[1](null);
    });
    act(() => {
      window.history.pushState(null, '', '/board?x=1#card/9');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(result.current[0]).toBe(9);
    act(() => {
      result.current[1](null);
    });
    expect(result.current[0]).toBeNull();
    goBack.mockRestore();
  });
});
