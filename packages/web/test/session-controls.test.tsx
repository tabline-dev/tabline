import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { resumeHereWarning, SessionControls } from '../src/components/SessionControls.tsx';
import type { TerminalAction } from '../src/terminal-action.ts';

function setup(action: TerminalAction) {
  const onOpen = vi.fn();
  const onStart = vi.fn();
  render(<SessionControls action={action} onOpen={onOpen} onStart={onStart} />);
  return { onOpen, onStart };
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

  it('resumes here with a warning that the session runs elsewhere', () => {
    const { onStart } = setup({ kind: 'resume-here', sessionId: 's3' });
    expect(screen.getByText(resumeHereWarning)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Resume here' }));
    expect(onStart).toHaveBeenCalledWith('s3');
  });
});
