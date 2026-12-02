import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storedSetting, useStoredSetting } from '../src/workbench/stored-setting.ts';

const colour = storedSetting(
  'test.colour',
  (raw) => (raw === 'red' || raw === 'blue' ? raw : 'blue'),
  (value) => value,
);

describe('storedSetting', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('reads the parsed stored value, falling back to the default', () => {
    expect(colour.read()).toBe('blue');
    localStorage.setItem('test.colour', 'red');
    expect(colour.read()).toBe('red');
  });

  it('returns the same value while storage holds the same text', () => {
    const wide = storedSetting(
      'test.object',
      (raw) => ({ raw }),
      (value) => String(value.raw),
    );
    expect(wide.read()).toBe(wide.read());
  });

  it('stores a written value and tells subscribers', () => {
    const listener = vi.fn();
    const unsubscribe = colour.subscribe(listener);
    colour.write('red');
    expect(localStorage.getItem('test.colour')).toBe('red');
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
    colour.write('blue');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('re-renders a component using the setting when it is written elsewhere', () => {
    const { result } = renderHook(() => useStoredSetting(colour));
    expect(result.current).toBe('blue');
    act(() => {
      colour.write('red');
    });
    expect(result.current).toBe('red');
  });

  it('follows a change written by another window', () => {
    const { result } = renderHook(() => useStoredSetting(colour));
    act(() => {
      localStorage.setItem('test.colour', 'red');
      window.dispatchEvent(new StorageEvent('storage', { key: 'test.colour' }));
    });
    expect(result.current).toBe('red');
  });
});
