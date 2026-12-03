import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  askingElsewhereMessage,
  type MoveState,
  movingMessage,
  resumeHereWarning,
  SessionControls,
  workingElsewhereMessage,
} from '../src/components/SessionControls.tsx';
import type { TerminalAction } from '../src/terminal-action.ts';

function setup(action: TerminalAction, move: MoveState = 'failed') {
  const onOpen = vi.fn();
  const onStart = vi.fn();
  const onMove = vi.fn();
  render(
    <SessionControls
      action={action}
      move={move}
      onOpen={onOpen}
      onStart={onStart}
      onMove={onMove}
    />,
  );
  return { onOpen, onStart, onMove };
}

describe('SessionControls', () => {
  it('opens the terminal of the current session', () => {
    const { onOpen } = setup({ kind: 'open', sessionId: 's1' });
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    expect(onOpen).toHaveBeenCalledWith('s1');
    expect(screen.queryByText(resumeHereWarning)).toBeNull();
  });

  it('starts a fresh session', () => {
    const { onStart } = setup({ kind: 'start' });
    fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
    expect(onStart).toHaveBeenCalledWith(null);
  });

  it('makes Start session the prominent action', () => {
    setup({ kind: 'start' });
    expect(screen.getByRole('button', { name: 'Start session' }).className).toContain(
      'button-primary',
    );
  });

  it('resumes an ended session without a warning', () => {
    const { onStart } = setup({ kind: 'resume', sessionId: 's2' });
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(onStart).toHaveBeenCalledWith('s2');
    expect(screen.queryByText(resumeHereWarning)).toBeNull();
  });

  it('offers Move here, not Resume here, after a move that failed for another reason', () => {
    const { onMove } = setup({ kind: 'resume-here', sessionId: 's3', busy: null }, 'failed');
    fireEvent.click(screen.getByRole('button', { name: 'Move here' }));
    expect(onMove).toHaveBeenCalledWith('s3');
    expect(screen.queryByRole('button', { name: 'Resume here' })).toBeNull();
  });

  it('resumes here with a warning only when the other process could not be identified', () => {
    const { onStart } = setup({ kind: 'resume-here', sessionId: 's3', busy: null }, 'unidentified');
    expect(screen.getByText(resumeHereWarning)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Resume here' }));
    expect(onStart).toHaveBeenCalledWith('s3');
  });

  it('says the session is being moved while it is', () => {
    setup({ kind: 'resume-here', sessionId: 's3', busy: null }, 'moving');
    expect(screen.getByRole('status').textContent).toBe(movingMessage);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers Move here while Claude asks you something in another terminal', () => {
    const { onMove } = setup({ kind: 'resume-here', sessionId: 's3', busy: 'asking' }, 'idle');
    expect(screen.getByText(askingElsewhereMessage)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Move here' }));
    expect(onMove).toHaveBeenCalledWith('s3');
  });

  it('offers Move here while Claude works in another terminal', () => {
    const { onMove } = setup({ kind: 'resume-here', sessionId: 's3', busy: 'working' }, 'idle');
    expect(screen.getByText(workingElsewhereMessage)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Move here' }));
    expect(onMove).toHaveBeenCalledWith('s3');
    expect(screen.queryByRole('button', { name: 'Resume here' })).toBeNull();
  });
});
