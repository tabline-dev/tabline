import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UndoToast, undoToastDuration } from '../src/components/UndoToast.tsx';

function renderToast() {
  const handlers = { onUndo: vi.fn(), onDismiss: vi.fn(), onReturnFocus: vi.fn() };
  render(<UndoToast message="Step deleted" {...handlers} />);
  return handlers;
}

function elapse(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('UndoToast', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('announces what was deleted next to a check icon that keeps it and a cross that undoes it', () => {
    renderToast();
    expect(screen.getByRole('status').textContent).toBe('Step deleted');
    const keep = screen.getByRole('button', { name: 'Keep deleted' });
    const undo = screen.getByRole('button', { name: 'Undo delete' });
    expect(keep.textContent).toBe('✓');
    expect(keep.title).toBe('Keep deleted');
    expect(undo.textContent).toBe('✕');
    expect(undo.title).toBe('Undo delete');
  });

  it('goes away without undoing and gives focus back when Keep deleted is pressed', async () => {
    const { onUndo, onDismiss, onReturnFocus } = renderToast();
    await userEvent.click(screen.getByRole('button', { name: 'Keep deleted' }));
    expect(onUndo).not.toHaveBeenCalled();
    expect(onReturnFocus).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('puts the message into its live region after the region is on the page', async () => {
    const changedRegions: Node[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) changedRegions.push(record.target);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    renderToast();
    await Promise.resolve();
    observer.disconnect();
    expect(changedRegions).toContain(screen.getByRole('status'));
  });

  it('takes focus on its Undo delete button when it appears', () => {
    renderToast();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Undo delete' }));
  });

  it('undoes, gives focus back and goes away when Undo delete is pressed', async () => {
    const { onUndo, onDismiss, onReturnFocus } = renderToast();
    await userEvent.click(screen.getByRole('button', { name: 'Undo delete' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onReturnFocus).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('goes away by itself after six seconds and gives focus back from Undo delete', () => {
    vi.useFakeTimers();
    const { onDismiss, onReturnFocus } = renderToast();
    expect(undoToastDuration).toBe(6000);
    elapse(5999);
    expect(onDismiss).not.toHaveBeenCalled();
    elapse(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onReturnFocus).toHaveBeenCalledTimes(1);
  });

  it('leaves focus alone when it goes away after focus moved elsewhere', () => {
    vi.useFakeTimers();
    const { onDismiss, onReturnFocus } = renderToast();
    act(() => {
      screen.getByRole('button', { name: 'Undo delete' }).blur();
    });
    elapse(undoToastDuration);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onReturnFocus).not.toHaveBeenCalled();
  });

  it('waits while the pointer is over it and counts the rest once it leaves', () => {
    vi.useFakeTimers();
    const { onDismiss } = renderToast();
    const toast = screen.getByRole('status').parentElement as HTMLElement;
    elapse(2000);
    fireEvent.mouseEnter(toast);
    elapse(60_000);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.mouseLeave(toast);
    elapse(3999);
    expect(onDismiss).not.toHaveBeenCalled();
    elapse(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('waits while the user brings focus back into it', () => {
    vi.useFakeTimers();
    const { onDismiss } = renderToast();
    const undo = screen.getByRole('button', { name: 'Undo delete' });
    act(() => {
      undo.blur();
    });
    act(() => {
      undo.focus();
    });
    elapse(60_000);
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      undo.blur();
    });
    elapse(undoToastDuration);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('goes away and gives focus back on Escape', async () => {
    const { onUndo, onDismiss, onReturnFocus } = renderToast();
    await userEvent.keyboard('{Escape}');
    expect(onUndo).not.toHaveBeenCalled();
    expect(onReturnFocus).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
