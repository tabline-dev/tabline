import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useSharedList } from '../src/workbench/use-shared-list.ts';

describe('useSharedList', () => {
  it('returns the same list while the content is equal, in new objects', () => {
    const { result, rerender } = renderHook(({ list }) => useSharedList(list), {
      initialProps: { list: [{ id: 1 }, { id: 2 }] },
    });
    const first = result.current;
    rerender({ list: [{ id: 1 }, { id: 2 }] });
    expect(result.current).toBe(first);
  });

  it('keeps the unchanged items when one item changes', () => {
    const { result, rerender } = renderHook(({ list }) => useSharedList(list), {
      initialProps: { list: [{ id: 1 }, { id: 2 }] },
    });
    const first = result.current;
    rerender({ list: [{ id: 1 }, { id: 3 }] });
    expect(result.current).not.toBe(first);
    expect(result.current[0]).toBe(first[0]);
    expect(result.current[1]).toEqual({ id: 3 });
  });
});
