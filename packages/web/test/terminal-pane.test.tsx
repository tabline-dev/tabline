import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Session } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemTerminalTheme } from '../src/api/client.ts';
import {
  movingMessage,
  resumeHereWarning,
  workingElsewhereMessage,
} from '../src/components/SessionControls.tsx';
import type { TerminalAppearance } from '../src/terminal-appearance.ts';
import type { TerminalSource } from '../src/terminal-state.ts';
import { recordedSystemTheme } from './system-terminal-theme.ts';

const { startSession, moveSession, getTerminalTheme } = vi.hoisted(() => ({
  startSession: vi.fn(),
  moveSession: vi.fn(),
  getTerminalTheme: vi.fn(),
}));
const terminalMounts = vi.hoisted(() => ({
  sources: [] as unknown[],
  backgrounds: [] as string[],
}));

vi.mock('../src/api/client.ts', () => ({ startSession, moveSession, getTerminalTheme }));
vi.mock('../src/components/TerminalView.tsx', () => ({
  TerminalView: ({
    source,
    onClosed,
    appearance,
  }: {
    source: TerminalSource;
    onClosed: () => void;
    appearance: TerminalAppearance;
  }) => {
    const [backgroundAtMount] = useState(appearance.theme.background ?? 'tracker');
    useEffect(() => {
      terminalMounts.sources.push(source);
    }, [source]);
    useEffect(() => {
      terminalMounts.backgrounds.push(backgroundAtMount);
    }, [backgroundAtMount]);
    return (
      <div
        data-testid="terminal-view"
        data-font-size={String(appearance.fontSize)}
        data-background={appearance.theme.background ?? 'tracker'}
      >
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
    title: null,
    titleKind: null,
    claudePid: null,
    contextCardId: null,
    ...overrides,
  };
}

async function freshTerminalPane() {
  vi.resetModules();
  return (await import('../src/components/TerminalPane.tsx')).TerminalPane;
}

function renderPane(sessions: readonly Session[], visible = true) {
  const result = render(
    <TerminalPane cardId={1} sessions={sessions} takeFocus visible={visible} />,
  );
  return (next: readonly Session[], nextVisible = visible) => {
    result.rerender(<TerminalPane cardId={1} sessions={next} takeFocus visible={nextVisible} />);
  };
}

const outsideTmux = (overrides: Partial<Session> = {}) =>
  session({ tmuxTarget: null, tmuxSocket: null, state: 'waiting_for_you', ...overrides });

describe('TerminalPane', () => {
  beforeEach(() => {
    startSession.mockReset();
    moveSession.mockReset();
    getTerminalTheme.mockResolvedValue(recordedSystemTheme);
    terminalMounts.sources = [];
    terminalMounts.backgrounds = [];
    localStorage.clear();
  });

  it('sizes the terminal font by the chosen text size with the Tracker look', async () => {
    localStorage.setItem('tracker.textSize', 'large');
    localStorage.setItem('tracker.terminalTheme', 'tracker');
    renderPane([session()]);
    const view = await screen.findByTestId('terminal-view');
    expect(view.dataset['fontSize']).toBe('15');
    expect(view.dataset['background']).toBe('tracker');
  });

  it('gives the terminal the look of the system terminal by default', async () => {
    localStorage.setItem('tracker.textSize', 'large');
    renderPane([session()]);
    await waitFor(() => {
      expect(screen.getByTestId('terminal-view').dataset['background']).toBe('#300a24');
    });
    expect(screen.getByTestId('terminal-view').dataset['fontSize']).toBe('17');
  });

  it('mounts the terminal once, in the system look, when the theme arrives after the card', async () => {
    let answer: (theme: SystemTerminalTheme) => void = () => undefined;
    getTerminalTheme.mockReturnValue(
      new Promise<SystemTerminalTheme>((resolve) => {
        answer = resolve;
      }),
    );
    const FreshPane = await freshTerminalPane();
    render(<FreshPane cardId={1} sessions={[session()]} takeFocus visible />);
    await import('../src/components/TerminalView.tsx');
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.getByText('Loading terminal…')).toBeDefined();
    expect(screen.queryByTestId('terminal-view')).toBeNull();
    answer(recordedSystemTheme);
    await screen.findByTestId('terminal-view');
    expect(terminalMounts.backgrounds).toEqual(['#300a24']);
  });

  it('shows the terminal in the Tracker look when the system terminal cannot be read', async () => {
    getTerminalTheme.mockRejectedValue(new Error('offline'));
    const FreshPane = await freshTerminalPane();
    render(<FreshPane cardId={1} sessions={[session()]} takeFocus visible />);
    await screen.findByTestId('terminal-view');
    expect(terminalMounts.backgrounds).toEqual(['tracker']);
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

  it.each(['waiting_for_you', 'idle'] as const)(
    'moves a %s session from another terminal into the board and attaches it',
    async (state) => {
      let moved: (answer: { target: string }) => void = () => undefined;
      moveSession.mockReturnValue(
        new Promise<{ target: string }>((resolve) => {
          moved = resolve;
        }),
      );
      renderPane([outsideTmux({ state })]);
      expect((await screen.findByRole('status')).textContent).toBe(movingMessage);
      expect(moveSession).toHaveBeenCalledWith('s1');
      moved({ target: 'trk-9' });
      await waitFor(() => {
        expect(terminalMounts.sources).toEqual([{ target: 'trk-9' }]);
      });
      expect(screen.queryByRole('button', { name: 'Resume here' })).toBeNull();
    },
  );

  it('waits until its pane is visible before moving the session', async () => {
    moveSession.mockResolvedValue({ target: 'trk-9' });
    const update = renderPane([outsideTmux()], false);
    expect(moveSession).not.toHaveBeenCalled();
    update([outsideTmux()], true);
    await waitFor(() => {
      expect(moveSession).toHaveBeenCalledOnce();
    });
    update([outsideTmux({ lastMessage: 'refreshed' })], true);
    update([outsideTmux({ lastMessage: 'refreshed' })], false);
    update([outsideTmux({ lastMessage: 'refreshed' })], true);
    expect(moveSession).toHaveBeenCalledOnce();
  });

  it('falls back to Resume here with its warning and the reason when the move fails', async () => {
    moveSession.mockRejectedValue(
      new Error('Claude Code (process 7) did not exit within 5 seconds'),
    );
    renderPane([outsideTmux()]);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Claude Code (process 7) did not exit within 5 seconds',
    );
    expect(screen.getByRole('button', { name: 'Resume here' })).toBeDefined();
    expect(screen.getByText(resumeHereWarning)).toBeDefined();
    expect(moveSession).toHaveBeenCalledOnce();
  });

  it('leaves a working session in its terminal and offers Move here', async () => {
    moveSession.mockResolvedValue({ target: 'trk-9' });
    renderPane([outsideTmux({ state: 'working' })]);
    expect(screen.getByText(workingElsewhereMessage)).toBeDefined();
    expect(moveSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Move here' }));
    await waitFor(() => {
      expect(terminalMounts.sources).toEqual([{ target: 'trk-9' }]);
    });
    expect(moveSession).toHaveBeenCalledWith('s1');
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
