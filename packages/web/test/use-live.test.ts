import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/api/events.ts', () => ({
  onChange: (listener: () => void) => {
    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
    };
  },
}));

const changeListeners = new Set<() => void>();

const { useLive } = await import('../src/api/use-live.ts');

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe('useLive', () => {
  it('keeps the newest response when an older one arrives last', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const loads = [first.promise, second.promise];
    const load = vi.fn(() => loads.shift() ?? Promise.resolve('unexpected'));
    const { result } = renderHook(() => useLive('card:1', load));
    act(() => {
      for (const listener of changeListeners) listener();
    });
    await act(async () => {
      second.resolve('newer');
      await second.promise;
    });
    await act(async () => {
      first.resolve('older');
      await first.promise;
    });
    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', value: 'newer' });
    });
    expect(load).toHaveBeenCalledTimes(2);
  });
});
