import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UndoToast, undoToastDuration } from '../src/components/UndoToast.tsx';

describe('UndoToast', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('announces what was deleted with an Undo button', () => {
    render(<UndoToast message="Step deleted" onUndo={vi.fn()} onDismiss={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe('Step deleted · Undo');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDefined();
  });

  it('undoes and goes away when Undo is pressed', async () => {
    const onUndo = vi.fn();
    const onDismiss = vi.fn();
    render(<UndoToast message="Note deleted" onUndo={onUndo} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('goes away by itself after six seconds', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(<UndoToast message="Step deleted" onUndo={vi.fn()} onDismiss={onDismiss} />);
    expect(undoToastDuration).toBe(6000);
    act(() => {
      vi.advanceTimersByTime(5999);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
