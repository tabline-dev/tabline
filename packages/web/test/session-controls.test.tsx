import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { resumingLabel } from '../src/components/ResumeButton.tsx';
import {
  askingElsewhereMessage,
  type MoveState,
  movingMessage,
  resumeHereWarning,
  SessionControls,
  workingElsewhereMessage,
} from '../src/components/SessionControls.tsx';
import type { TerminalAction } from '../src/terminal-action.ts';

vi.mock('../src/api/client.ts', () => ({
  getSessionTelegram: () => new Promise(() => undefined),
  getTelegramStatus: () => new Promise(() => undefined),
}));

function setup(action: TerminalAction, move: MoveState = 'failed', resuming = false) {
  const onOpen = vi.fn();
  const onStart = vi.fn();
  const onResume = vi.fn();
  const onMove = vi.fn();
  render(
    <SessionControls
      action={action}
      move={move}
      onOpen={onOpen}
      onStart={onStart}
      onResume={onResume}
      onMove={onMove}
      disabled={resuming}
      resuming={resuming}
    />,
  );
  return { onOpen, onStart, onResume, onMove };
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
    expect(onStart).toHaveBeenCalledWith();
  });

  it('makes Start session the prominent action', () => {
    setup({ kind: 'start' });
    expect(screen.getByRole('button', { name: 'Start session' }).className).toContain(
      'button-primary',
    );
  });

  it('resumes an ended session without a warning', () => {
    const { onResume } = setup({ kind: 'resume', sessionId: 's2' });
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(onResume).toHaveBeenCalledWith('s2');
    expect(screen.queryByText(resumeHereWarning)).toBeNull();
  });

  it('offers Move here, not Resume here, after a move that failed for another reason', () => {
    const { onMove } = setup({ kind: 'resume-here', sessionId: 's3', busy: null }, 'failed');
    fireEvent.click(screen.getByRole('button', { name: 'Move here' }));
    expect(onMove).toHaveBeenCalledWith('s3');
    expect(screen.queryByRole('button', { name: 'Resume here' })).toBeNull();
  });

  it('resumes here with a warning only when the other process could not be identified', () => {
    const { onResume } = setup(
      { kind: 'resume-here', sessionId: 's3', busy: null },
      'unidentified',
    );
    expect(screen.getByText(resumeHereWarning)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Resume here' }));
    expect(onResume).toHaveBeenCalledWith('s3');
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

  it('shows Resuming… with a spinner on a disabled, busy Resume while the resume is in flight', () => {
    setup({ kind: 'resume', sessionId: 's2' }, 'idle', true);
    const button = screen.getByRole('button', { name: resumingLabel });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.querySelector('.indicator-spinner')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull();
  });

  it('shows Resuming… on Resume here while the resume is in flight', () => {
    setup({ kind: 'resume-here', sessionId: 's3', busy: null }, 'unidentified', true);
    const button = screen.getByRole('button', { name: resumingLabel });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Resume here' })).toBeNull();
  });

  it('keeps Resume plain while no resume is in flight', () => {
    setup({ kind: 'resume', sessionId: 's2' }, 'idle');
    const button = screen.getByRole('button', { name: 'Resume' });
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.querySelector('.indicator-spinner')).toBeNull();
  });

  it('never marks Move here or Open terminal busy', () => {
    setup({ kind: 'resume-here', sessionId: 's3', busy: null }, 'idle', true);
    expect(screen.getByRole('button', { name: 'Move here' }).hasAttribute('aria-busy')).toBe(false);
  });
});
