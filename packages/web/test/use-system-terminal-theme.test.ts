import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordedSystemTheme } from './system-terminal-theme.ts';

const { getTerminalTheme } = vi.hoisted(() => ({ getTerminalTheme: vi.fn() }));

vi.mock('../src/api/client.ts', () => ({ getTerminalTheme }));

async function freshHook() {
  vi.resetModules();
  const module = await import('../src/workbench/use-system-terminal-theme.ts');
  return module.useSystemTerminalTheme;
}

describe('useSystemTerminalTheme', () => {
  beforeEach(() => {
    getTerminalTheme.mockReset();
  });

  it('asks the server once and shares the answer', async () => {
    getTerminalTheme.mockResolvedValue(recordedSystemTheme);
    const useSystemTerminalTheme = await freshHook();
    const first = renderHook(() => useSystemTerminalTheme());
    const second = renderHook(() => useSystemTerminalTheme());
    expect(first.result.current).toBeNull();
    await waitFor(() => {
      expect(first.result.current).toEqual(recordedSystemTheme);
    });
    expect(second.result.current).toEqual(recordedSystemTheme);
    expect(getTerminalTheme).toHaveBeenCalledOnce();
  });

  it('treats a failed request as no system terminal', async () => {
    getTerminalTheme.mockRejectedValue(new Error('offline'));
    const useSystemTerminalTheme = await freshHook();
    const { result } = renderHook(() => useSystemTerminalTheme());
    await waitFor(() => {
      expect(result.current).toEqual({ source: 'none' });
    });
  });
});
