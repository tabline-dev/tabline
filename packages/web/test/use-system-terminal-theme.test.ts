import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordedSystemTheme } from './system-terminal-theme.ts';

const { getTerminalTheme } = vi.hoisted(() => ({ getTerminalTheme: vi.fn() }));

vi.mock('../src/api/client.ts', () => ({ getTerminalTheme }));

async function freshModule() {
  vi.resetModules();
  return import('../src/workbench/use-system-terminal-theme.ts');
}

async function freshHook() {
  return (await freshModule()).useSystemTerminalTheme;
}

describe('useSystemTerminalTheme', () => {
  beforeEach(() => {
    getTerminalTheme.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks the server once and shares the answer', async () => {
    getTerminalTheme.mockResolvedValue(recordedSystemTheme);
    const useSystemTerminalTheme = await freshHook();
    const first = renderHook(() => useSystemTerminalTheme());
    const second = renderHook(() => useSystemTerminalTheme());
    expect(first.result.current).toEqual({ status: 'loading' });
    await waitFor(() => {
      expect(first.result.current).toEqual({ status: 'ready', theme: recordedSystemTheme });
    });
    expect(second.result.current).toEqual({ status: 'ready', theme: recordedSystemTheme });
    expect(getTerminalTheme).toHaveBeenCalledOnce();
  });

  it('starts asking when the board starts, before any terminal is shown', async () => {
    getTerminalTheme.mockResolvedValue(recordedSystemTheme);
    const { startLoadingSystemTerminalTheme, useSystemTerminalTheme } = await freshModule();
    startLoadingSystemTerminalTheme();
    expect(getTerminalTheme).toHaveBeenCalledOnce();
    await Promise.resolve();
    const { result } = renderHook(() => useSystemTerminalTheme());
    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', theme: recordedSystemTheme });
    });
    expect(getTerminalTheme).toHaveBeenCalledOnce();
  });

  it('reports a failed request as failed, not as a machine without a system terminal', async () => {
    getTerminalTheme.mockRejectedValue(new Error('offline'));
    const useSystemTerminalTheme = await freshHook();
    const { result } = renderHook(() => useSystemTerminalTheme());
    await waitFor(() => {
      expect(result.current).toEqual({ status: 'failed' });
    });
  });

  it('asks again a few seconds after a failed request', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getTerminalTheme.mockRejectedValueOnce(new Error('offline'));
    getTerminalTheme.mockResolvedValue(recordedSystemTheme);
    const useSystemTerminalTheme = await freshHook();
    const { result } = renderHook(() => useSystemTerminalTheme());
    await waitFor(() => {
      expect(result.current).toEqual({ status: 'failed' });
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await waitFor(() => {
      expect(result.current).toEqual({ status: 'ready', theme: recordedSystemTheme });
    });
    expect(getTerminalTheme).toHaveBeenCalledTimes(2);
  });
});
