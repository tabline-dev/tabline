import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Session } from '@tracker/core/types';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resumeHereWarning } from '../src/components/SessionControls.tsx';
import type { TerminalSource } from '../src/terminal-state.ts';

const { startSession } = vi.hoisted(() => ({ startSession: vi.fn() }));
const terminalMounts = vi.hoisted(() => ({ sources: [] as unknown[] }));

vi.mock('../src/api/client.ts', () => ({ startSession }));
vi.mock('../src/components/TerminalView.tsx', () => ({
  TerminalView: ({
    source,
    onClosed,
    fontSize,
  }: {
    source: TerminalSource;
    onClosed: () => void;
    fontSize: number;
  }) => {
    useEffect(() => {
      terminalMounts.sources.push(source);
    }, [source]);
    return (
      <div data-testid="terminal-view" data-font-size={String(fontSize)}>
        <button type="button" onClick={onClosed}>
          drop connection
        </button>
      </div>
    );
  },
}));

const { TerminalPane } = await import('../src/components/TerminalPane.tsx');

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 's1',
    projectId: 1,
    cardId: 1,
    state: 'working',
    startedAt: '2026-11-27T10:00:00.000Z',
    lastActivityAt: '2026-11-27T10:05:00.000Z',
    lastMessage: null,
    tmuxTarget: 'trk-1',
    tmuxSocket: 'sock',
    tmuxServerPid: 1,
    ...overrides,
  };
}

function renderPane(sessions: readonly Session[]) {
  const result = render(<TerminalPane cardId={1} sessions={sessions} takeFocus />);
  return (next: readonly Session[]) => {
    result.rerender(<TerminalPane cardId={1} sessions={next} takeFocus />);
  };
}

describe('TerminalPane', () => {
  beforeEach(() => {
    startSession.mockReset();
    terminalMounts.sources = [];
    localStorage.clear();
  });

  it('sizes the terminal font by the chosen text size', async () => {
    localStorage.setItem('tracker.textSize', 'large');
    renderPane([session()]);
    expect((await screen.findByTestId('terminal-view')).dataset['fontSize']).toBe('15');
  });

  it('attaches the terminal of a live tmux session by itself', async () => {
    renderPane([session()]);
    expect(await screen.findByTestId('terminal-view')).toBeDefined();
    expect(terminalMounts.sources).toEqual([{ sessionId: 's1' }]);
    expect(screen.queryByRole('button', { name: 'Open terminal' })).toBeNull();
  });

  it('keeps the same terminal when the card refreshes with the same session', async () => {
    const update = renderPane([session()]);
    await screen.findByTestId('terminal-view');
    update([session({ lastMessage: 'still going' })]);
    expect(terminalMounts.sources).toHaveLength(1);
  });

  it('attaches the new session when another one becomes current', async () => {
    const update = renderPane([session()]);
    await screen.findByTestId('terminal-view');
    update([
      session({ state: 'ended' }),
      session({ id: 's2', tmuxTarget: 'trk-2', startedAt: '2026-11-27T11:00:00.000Z' }),
    ]);
    await waitFor(() => {
      expect(terminalMounts.sources).toEqual([{ sessionId: 's1' }, { sessionId: 's2' }]);
    });
    expect(screen.getAllByTestId('terminal-view')).toHaveLength(1);
  });

  it('offers to open the terminal again after the connection drops', async () => {
    renderPane([session()]);
    fireEvent.click(await screen.findByRole('button', { name: 'drop connection' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    await waitFor(() => {
      expect(terminalMounts.sources).toHaveLength(2);
    });
    expect(screen.queryByRole('button', { name: 'Open terminal' })).toBeNull();
  });

  it('offers a prominent Start session without any session', () => {
    renderPane([]);
    const start = screen.getByRole('button', { name: 'Start session' });
    expect(start.closest('.terminal-pane-centered')).not.toBeNull();
    expect(screen.queryByTestId('terminal-view')).toBeNull();
  });

  it('offers Resume here with its warning for a session outside tmux', () => {
    renderPane([session({ tmuxTarget: null, tmuxSocket: null })]);
    expect(screen.getByRole('button', { name: 'Resume here' })).toBeDefined();
    expect(screen.getByText(resumeHereWarning)).toBeDefined();
    expect(screen.queryByTestId('terminal-view')).toBeNull();
  });

  it('offers Resume for an ended session', () => {
    renderPane([session({ state: 'ended' })]);
    expect(screen.getByRole('button', { name: 'Resume' })).toBeDefined();
  });

  it('starts one session when Start is clicked twice quickly', async () => {
    startSession.mockReturnValue(new Promise(() => undefined));
    renderPane([]);
    const start = screen.getByRole('button', { name: 'Start session' });
    fireEvent.click(start);
    fireEvent.click(start);
    await waitFor(() => {
      expect(start.hasAttribute('disabled')).toBe(true);
    });
    expect(startSession).toHaveBeenCalledTimes(1);
  });

  it('keeps the controls disabled while the launched terminal waits for its session', async () => {
    startSession.mockResolvedValue({ target: 'trk-1' });
    renderPane([]);
    fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
    await waitFor(() => {
      expect(terminalMounts.sources).toEqual([{ target: 'trk-1' }]);
    });
    expect(screen.getByRole('button', { name: 'Start session' }).hasAttribute('disabled')).toBe(
      true,
    );
  });

  it('keeps the launched terminal once its session shows up', async () => {
    startSession.mockResolvedValue({ target: 'trk-1' });
    const update = renderPane([]);
    fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
    await screen.findByTestId('terminal-view');
    update([session()]);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Start session' })).toBeNull();
    });
    expect(terminalMounts.sources).toEqual([{ target: 'trk-1' }]);
  });

  it('shows the start failure', async () => {
    startSession.mockRejectedValue(new Error('tmux is not installed'));
    renderPane([]);
    fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
    expect((await screen.findByRole('alert')).textContent).toBe('tmux is not installed');
  });

  it('keeps the terminal on screen until the user picks the next action', async () => {
    const update = renderPane([session()]);
    await screen.findByTestId('terminal-view');
    update([session({ state: 'ended' })]);
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeDefined();
    expect(screen.getByTestId('terminal-view')).toBeDefined();
  });
});
