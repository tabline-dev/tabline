import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Session } from '@tracker/core/types';
import { useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemTerminalTheme } from '../src/api/client.ts';
import { resumingLabel } from '../src/components/ResumeButton.tsx';
import {
  askingElsewhereMessage,
  movingMessage,
  resumeHereWarning,
  runningElsewhereMessage,
  startingMessage,
  workingElsewhereMessage,
} from '../src/components/SessionControls.tsx';
import type { TerminalAppearance } from '../src/terminal-appearance.ts';
import type { TerminalSource } from '../src/terminal-state.ts';
import type { FileLinks } from '../src/workbench/file-links.ts';
import { recordedSystemTheme } from './system-terminal-theme.ts';

const {
  startSession,
  moveSession,
  getTerminalTheme,
  listSessionCopies,
  keepSessionCopy,
  getSessionProcess,
  continueSession,
  unpauseSession,
  getLaunchStages,
  getSessionTelegram,
  getTelegramStatus,
  listCardFiles,
  fetchSessionFile,
} = vi.hoisted(() => ({
  listCardFiles: vi.fn<(cardId: number) => Promise<unknown>>(() => Promise.resolve([])),
  fetchSessionFile: vi.fn(),
  getLaunchStages: vi.fn(),
  getSessionTelegram: vi.fn(),
  getTelegramStatus: vi.fn(),
  startSession: vi.fn(),
  moveSession: vi.fn(),
  getTerminalTheme: vi.fn(),
  listSessionCopies: vi.fn(),
  keepSessionCopy: vi.fn(),
  getSessionProcess: vi.fn(),
  continueSession: vi.fn(),
  unpauseSession: vi.fn(),
}));
const terminalMounts = vi.hoisted(() => ({
  sources: [] as unknown[],
  backgrounds: [] as string[],
}));

vi.mock('../src/api/client.ts', () => ({
  listCardFiles,
  fetchSessionFile,
  getSessionTelegram,
  getTelegramStatus,
  getLaunchStages,
  startSession,
  moveSession,
  getTerminalTheme,
  listSessionCopies,
  keepSessionCopy,
  getSessionProcess,
  continueSession,
  unpauseSession,
}));
vi.mock('../src/api/events.ts', () => ({ onChange: () => () => undefined }));
vi.mock('../src/components/TerminalView.tsx', () => ({
  TerminalView: ({
    source,
    onClosed,
    appearance,
    files,
  }: {
    source: TerminalSource;
    onClosed: () => void;
    appearance: TerminalAppearance;
    files: FileLinks;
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
        <button
          type="button"
          onClick={() => {
            const file = files.find('docs/plan.txt');
            if (file !== null) files.open(file);
          }}
        >
          docs/plan.txt
        </button>
      </div>
    );
  },
}));

const { TerminalPane } = await import('../src/components/TerminalPane.tsx');
const { clockTime } = await import('../src/time.ts');
const { announceRelaunch } = await import('../src/launch-notices.ts');
const longReset = '2026-12-03T15:00:00.000Z';
const { claimMoveAttempt, forgetAttemptedMoves } = await import(
  '../src/workbench/move-attempts.ts'
);
const { rememberCardLaunch, forgetCardLaunch } = await import(
  '../src/workbench/pending-launches.ts'
);
const { forgetCardLaunches, launchCardSession } = await import('../src/workbench/card-launches.ts');

function session(overrides: Partial<Session> = {}): Session {
  return {
    id: 's1',
    projectId: 1,
    cardId: 1,
    state: 'working',
    startedAt: '2026-11-27T10:00:00.000Z',
    runStartedAt: '2026-11-27T10:00:00.000Z',
    lastActivityAt: '2026-11-27T10:05:00.000Z',
    lastMessage: null,
    tmuxTarget: 'tabline-1',
    tmuxSocket: 'sock',
    tmuxServerPid: 1,
    title: null,
    titleKind: null,
    claudePid: null,
    contextCardId: null,
    pausedUntil: null,
    pauseReason: null,
    contextPercent: null,
    costUsd: null,
    cwd: null,
    askingMessage: null,
    claudeArgs: null,
    icon: null,
    runningAgents: 0,
    ...overrides,
  };
}

async function freshTerminalPane() {
  vi.resetModules();
  return (await import('../src/components/TerminalPane.tsx')).TerminalPane;
}

function renderPane(sessions: readonly Session[], visible = true, openedByUser = true) {
  const result = render(
    <TerminalPane
      cardId={1}
      sessions={sessions}
      takeFocus
      visible={visible}
      openedByUser={openedByUser}
    />,
  );
  return (next: readonly Session[], nextVisible = visible) => {
    result.rerender(
      <TerminalPane
        cardId={1}
        sessions={next}
        takeFocus
        visible={nextVisible}
        openedByUser={openedByUser}
      />,
    );
  };
}

function setPageVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

const outsideTmux = (overrides: Partial<Session> = {}) =>
  session({ tmuxTarget: null, tmuxSocket: null, state: 'done', ...overrides });

describe('TerminalPane', () => {
  beforeEach(() => {
    getSessionTelegram.mockReturnValue(new Promise(() => undefined));
    getTelegramStatus.mockReturnValue(new Promise(() => undefined));
    startSession.mockReset();
    moveSession.mockReset();
    listSessionCopies.mockReset();
    listSessionCopies.mockResolvedValue({ copies: [] });
    keepSessionCopy.mockReset();
    getSessionProcess.mockReset();
    getSessionProcess.mockResolvedValue({ state: 'running' });
    continueSession.mockReset();
    forgetAttemptedMoves();
    forgetCardLaunch(1);
    forgetCardLaunches();
    getLaunchStages.mockReset();
    getLaunchStages.mockResolvedValue({ stages: [] });
    setPageVisibility('visible');
    getTerminalTheme.mockResolvedValue(recordedSystemTheme);
    terminalMounts.sources = [];
    terminalMounts.backgrounds = [];
    localStorage.clear();
  });

  it('sizes the terminal font by the chosen text size with the Tabline look', async () => {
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
    render(<FreshPane cardId={1} sessions={[session()]} takeFocus visible openedByUser />);
    await import('../src/components/TerminalView.tsx');
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.getByText('Loading terminal…')).toBeDefined();
    expect(screen.queryByTestId('terminal-view')).toBeNull();
    answer(recordedSystemTheme);
    await screen.findByTestId('terminal-view');
    expect(terminalMounts.backgrounds).toEqual(['#300a24']);
  });

  it('shows the terminal in the Tabline look when the system terminal cannot be read', async () => {
    getTerminalTheme.mockRejectedValue(new Error('offline'));
    const FreshPane = await freshTerminalPane();
    render(<FreshPane cardId={1} sessions={[session()]} takeFocus visible openedByUser />);
    await screen.findByTestId('terminal-view');
    expect(terminalMounts.backgrounds).toEqual(['tracker']);
  });

  it('attaches the terminal of a live tmux session by itself', async () => {
    renderPane([session()]);
    expect(await screen.findByTestId('terminal-view')).toBeDefined();
    expect(terminalMounts.sources).toEqual([{ sessionId: 's1' }]);
    expect(screen.queryByRole('button', { name: 'Open terminal' })).toBeNull();
  });

  it('attaches the terminal again when the board restarts the session for Telegram', async () => {
    renderPane([session()]);
    await screen.findByTestId('terminal-view');
    act(() => {
      announceRelaunch('s1');
    });
    await waitFor(() => {
      expect(terminalMounts.sources).toEqual([{ sessionId: 's1' }, { sessionId: 's1' }]);
    });
  });

  it('ignores a restart of a session of another card', async () => {
    renderPane([session()]);
    await screen.findByTestId('terminal-view');
    act(() => {
      announceRelaunch('other');
    });
    expect(terminalMounts.sources).toHaveLength(1);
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
      session({ id: 's2', tmuxTarget: 'tabline-2', startedAt: '2026-11-27T11:00:00.000Z' }),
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

  it.each(['done', 'idle'] as const)(
    'moves a %s session from another terminal into the board and attaches it',
    async (state) => {
      let moved: (answer: { target: string; sessionId: string }) => void = () => undefined;
      moveSession.mockReturnValue(
        new Promise<{ target: string; sessionId: string }>((resolve) => {
          moved = resolve;
        }),
      );
      renderPane([outsideTmux({ state })]);
      expect((await screen.findByRole('status')).textContent).toBe(movingMessage);
      expect(moveSession).toHaveBeenCalledWith('s1');
      moved({ target: 'tabline-9', sessionId: 's1' });
      await waitFor(() => {
        expect(terminalMounts.sources).toEqual([{ sessionId: 's1' }]);
      });
      expect(screen.queryByRole('button', { name: 'Resume here' })).toBeNull();
    },
  );

  it('waits until its pane is visible before moving the session', async () => {
    moveSession.mockResolvedValue({ target: 'tabline-9', sessionId: 's1' });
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

  it('does not move a session whose tab the user did not open, and offers Move here', async () => {
    moveSession.mockResolvedValue({ target: 'tabline-9', sessionId: 's1' });
    renderPane([outsideTmux()], true, false);
    expect(screen.getByText(runningElsewhereMessage)).toBeDefined();
    expect(screen.getByRole('button', { name: 'Move here' })).toBeDefined();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(moveSession).not.toHaveBeenCalled();
  });

  it('waits for the page to be visible before moving the session', async () => {
    moveSession.mockResolvedValue({ target: 'tabline-9', sessionId: 's1' });
    setPageVisibility('hidden');
    renderPane([outsideTmux()]);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(moveSession).not.toHaveBeenCalled();
    act(() => {
      setPageVisibility('visible');
    });
    await waitFor(() => {
      expect(moveSession).toHaveBeenCalledOnce();
    });
  });

  it('does not move the same session again when its pane mounts again', async () => {
    moveSession.mockReturnValue(new Promise(() => undefined));
    const first = render(
      <TerminalPane cardId={1} sessions={[outsideTmux()]} takeFocus visible openedByUser />,
    );
    await waitFor(() => {
      expect(moveSession).toHaveBeenCalledOnce();
    });
    first.unmount();
    render(<TerminalPane cardId={1} sessions={[outsideTmux()]} takeFocus visible openedByUser />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(moveSession).toHaveBeenCalledOnce();
  });

  it('never moves an ended session', async () => {
    renderPane([outsideTmux({ state: 'ended' })]);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(moveSession).not.toHaveBeenCalled();
  });

  it('warns when the session runs in several places and keeps the shown copy on request', async () => {
    listSessionCopies.mockResolvedValue({
      copies: [
        { pid: 10, target: '%1', shown: true },
        { pid: 11, target: '%2', shown: false },
        { pid: 12, target: null, shown: false },
      ],
    });
    keepSessionCopy.mockResolvedValue({ stopped: [11, 12], refused: [] });
    renderPane([session()]);
    expect(await screen.findByText('This session runs in 3 places')).toBeDefined();
    listSessionCopies.mockResolvedValue({ copies: [{ pid: 10, target: '%1', shown: true }] });
    fireEvent.click(screen.getByRole('button', { name: 'Keep this one, close the others' }));
    await waitFor(() => {
      expect(screen.queryByText('This session runs in 3 places')).toBeNull();
    });
    expect(keepSessionCopy).toHaveBeenCalledWith('s1');
  });

  it('shows no warning for a session that runs in one place', async () => {
    listSessionCopies.mockResolvedValue({ copies: [{ pid: 10, target: '%1', shown: true }] });
    renderPane([session()]);
    await screen.findByTestId('terminal-view');
    await waitFor(() => {
      expect(listSessionCopies).toHaveBeenCalledWith('s1');
    });
    expect(screen.queryByText(/runs in \d+ places/)).toBeNull();
  });

  it('shows why the move failed and offers Move here again, not Resume here', async () => {
    moveSession.mockRejectedValue(
      Object.assign(new Error('Claude Code (process 7) did not exit within 5 seconds'), {
        reason: 'still-running',
      }),
    );
    renderPane([outsideTmux()]);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Claude Code (process 7) did not exit within 5 seconds',
    );
    expect(screen.getByRole('button', { name: 'Move here' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Resume here' })).toBeNull();
    expect(moveSession).toHaveBeenCalledOnce();
  });

  it('offers Resume here with its warning only when the move could not identify the process', async () => {
    moveSession.mockRejectedValue(
      Object.assign(new Error('Process 7 is not your Claude Code, so the board left it running'), {
        reason: 'unidentified-process',
      }),
    );
    renderPane([outsideTmux()]);
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Resume here' })).toBeDefined();
    expect(screen.getByText(resumeHereWarning)).toBeDefined();
  });

  it('offers Move here, not Resume here, on a later visit after the automatic move was used', async () => {
    claimMoveAttempt('s1');
    renderPane([outsideTmux()]);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(moveSession).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Move here' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Resume here' })).toBeNull();
  });

  it('leaves a session that asks you something in its terminal and offers Move here', async () => {
    renderPane([outsideTmux({ state: 'asking' })]);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.getByText(askingElsewhereMessage)).toBeDefined();
    expect(moveSession).not.toHaveBeenCalled();
  });

  it('leaves a working session in its terminal and offers Move here', async () => {
    moveSession.mockResolvedValue({ target: 'tabline-9', sessionId: 's1' });
    renderPane([outsideTmux({ state: 'working' })]);
    expect(screen.getByText(workingElsewhereMessage)).toBeDefined();
    expect(moveSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Move here' }));
    await waitFor(() => {
      expect(terminalMounts.sources).toEqual([{ sessionId: 's1' }]);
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
    expect((await screen.findByRole('status')).textContent).toBe(startingMessage);
    expect(screen.queryByRole('button', { name: 'Start session' })).toBeNull();
    expect(startSession).toHaveBeenCalledTimes(1);
  });

  it('shows Starting… instead of Start while the launched terminal waits for its session', async () => {
    startSession.mockResolvedValue({ target: 'tabline-1', sessionId: null });
    renderPane([]);
    fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
    await waitFor(() => {
      expect(terminalMounts.sources).toEqual([{ target: 'tabline-1' }]);
    });
    expect(screen.getByRole('status').textContent).toBe(startingMessage);
    expect(screen.queryByRole('button', { name: 'Start session' })).toBeNull();
  });

  it('shows Starting… and the launched terminal for a card started from the New session form', async () => {
    rememberCardLaunch(1, 'tabline-5');
    renderPane([]);
    expect(screen.getByRole('status').textContent).toBe(startingMessage);
    expect(screen.queryByRole('button', { name: 'Start session' })).toBeNull();
    await waitFor(() => {
      expect(terminalMounts.sources).toEqual([{ target: 'tabline-5' }]);
    });
    expect(startSession).not.toHaveBeenCalled();
  });

  it('attaches a resumed session through its session record', async () => {
    startSession.mockResolvedValue({ target: '%4', sessionId: 's1' });
    renderPane([session({ state: 'ended' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => {
      expect(terminalMounts.sources).toEqual([{ sessionId: 's1' }]);
    });
    expect(startSession).toHaveBeenCalledWith(1, 's1', [], null, undefined);
  });

  describe('with the Telegram bot checkbox', () => {
    const ready = { state: 'signed-in', enabled: true, prerequisites: { plugin: true, bun: true } };
    const withTelegram = (telegram: object, status: object = ready) => {
      getSessionTelegram.mockResolvedValue({
        bot: null,
        ownBot: false,
        declined: false,
        ...telegram,
      });
      getTelegramStatus.mockResolvedValue(status);
      startSession.mockResolvedValue({ target: '%4', sessionId: 's1' });
      renderPane([session({ state: 'ended' })]);
    };
    const checkbox = () =>
      screen.findByRole<HTMLInputElement>('checkbox', { name: 'Telegram bot' });
    const resumedWith = async (telegramBot: boolean | undefined) => {
      fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
      await waitFor(() => {
        expect(startSession).toHaveBeenCalledWith(1, 's1', [], null, telegramBot);
      });
    };

    it('resumes without a bot once the checkbox is cleared', async () => {
      withTelegram({ bot: { username: 'tabline_1_bot' } });
      const box = await checkbox();
      expect(box.checked).toBe(true);
      fireEvent.click(box);
      await resumedWith(false);
    });

    it('resumes with a bot once the checkbox of a session that declined it is ticked', async () => {
      withTelegram({ declined: true });
      const box = await checkbox();
      expect(box.checked).toBe(false);
      fireEvent.click(box);
      await resumedWith(true);
    });

    it('leaves the choice to the server while the checkbox is untouched', async () => {
      withTelegram({});
      expect((await checkbox()).checked).toBe(true);
      await resumedWith(undefined);
    });

    it('is off and explains itself while the board cannot give bots', async () => {
      withTelegram({}, { ...ready, state: 'signed-out' });
      const box = await checkbox();
      expect([box.checked, box.disabled]).toEqual([false, true]);
      expect(box.closest('label')?.title).toContain('Sign in to Telegram');
    });

    it('is off for a session that still has its bot while Telegram is off', async () => {
      withTelegram({ bot: { username: 'tabline_1_bot' } }, { ...ready, enabled: false });
      const box = await checkbox();
      expect([box.checked, box.disabled]).toEqual([false, true]);
      expect(box.closest('label')?.title).toBe('Telegram is off on the Remote tab.');
    });
  });

  it('shows Resuming… on the pressed Resume while the request is pending and Resume again when it fails', async () => {
    const resuming = Promise.withResolvers<never>();
    startSession.mockReturnValue(resuming.promise);
    renderPane([session({ state: 'ended' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    const busy = await screen.findByRole('button', { name: resumingLabel });
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      resuming.reject(new Error('tmux is not installed'));
      await Promise.resolve();
    });
    const again = await screen.findByRole('button', { name: 'Resume' });
    expect(again.hasAttribute('aria-busy')).toBe(false);
    expect((again as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole('alert').textContent).toBe('tmux is not installed');
  });

  it('shows Resuming… on the Resume of a session that ended in the open terminal while it resumes', async () => {
    const resuming = Promise.withResolvers<never>();
    startSession.mockReturnValue(resuming.promise);
    const update = renderPane([session()]);
    await screen.findByTestId('terminal-view');
    update([session({ state: 'ended' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Resume' }));
    const busy = await screen.findByRole('button', { name: resumingLabel });
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      resuming.reject(new Error('tmux is not installed'));
      await Promise.resolve();
    });
    expect((await screen.findByRole('button', { name: 'Resume' })).hasAttribute('aria-busy')).toBe(
      false,
    );
  });

  it('keeps the launched terminal once its session shows up', async () => {
    startSession.mockResolvedValue({ target: 'tabline-1', sessionId: null });
    const update = renderPane([]);
    fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
    await screen.findByTestId('terminal-view');
    update([session()]);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Start session' })).toBeNull();
    });
    expect(terminalMounts.sources).toEqual([{ target: 'tabline-1' }]);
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

  it('says the session is paused and continues it on request', async () => {
    getSessionProcess.mockResolvedValue({ state: 'stopped' });
    continueSession.mockImplementation(() => {
      getSessionProcess.mockResolvedValue({ state: 'running' });
      return Promise.resolve({ state: 'running' });
    });
    renderPane([session()]);
    expect(await screen.findByText('Claude Code is stopped')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => {
      expect(screen.queryByText('Claude Code is stopped')).toBeNull();
    });
    expect(continueSession).toHaveBeenCalledWith('s1');
    expect(screen.getByTestId('terminal-view')).toBeDefined();
  });

  it('says until when a session is paused at the usage limit and resumes it on request', async () => {
    unpauseSession.mockResolvedValue(session({ state: 'idle' }));
    const resetsAt = '2026-12-03T15:00:00.000Z';
    renderPane([session({ state: 'paused', pauseReason: 'usage', pausedUntil: resetsAt })]);
    const notice = await screen.findByRole('region', { name: 'Paused session' });
    expect(notice.textContent).toContain(`Paused until ${clockTime(resetsAt)} (usage)`);
    expect(notice.querySelector('.indicator-paused')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Resume now' }));
    await waitFor(() => {
      expect(unpauseSession).toHaveBeenCalledWith('s1');
    });
  });

  it('shows only that Claude Code is stopped while a usage-paused session is also stopped', async () => {
    getSessionProcess.mockResolvedValue({ state: 'stopped' });
    renderPane([session({ state: 'paused', pauseReason: 'usage', pausedUntil: longReset })]);
    expect(await screen.findByText('Claude Code is stopped')).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Paused session' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume now' })).toBeNull();
  });

  it('says a session was paused by hand', async () => {
    renderPane([session({ state: 'paused', pauseReason: 'manual' })]);
    const notice = await screen.findByRole('region', { name: 'Paused session' });
    expect(notice.textContent).toContain('Paused by you');
  });

  it('shows why a paused session could not be resumed', async () => {
    unpauseSession.mockRejectedValue(new Error('Usage is still at 85%'));
    renderPane([session({ state: 'paused', pauseReason: 'manual' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Resume now' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Usage is still at 85%');
  });

  it('shows why the session could not be continued', async () => {
    getSessionProcess.mockResolvedValue({ state: 'stopped' });
    continueSession.mockRejectedValue(new Error('The session pane runs another program'));
    renderPane([session()]);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The session pane runs another program',
    );
  });

  it('shows nothing about the process while the session runs', async () => {
    renderPane([session()]);
    await screen.findByTestId('terminal-view');
    await waitFor(() => {
      expect(getSessionProcess).toHaveBeenCalledWith('s1');
    });
    expect(screen.queryByText('Claude Code is stopped')).toBeNull();
    expect(screen.queryByText('The session ended')).toBeNull();
  });

  it('says the session ended and offers Resume once the process in its pane has exited', async () => {
    getSessionProcess.mockResolvedValue({ state: 'ended' });
    startSession.mockResolvedValue({ target: '%4', sessionId: 's1' });
    renderPane([session()]);
    expect(await screen.findByText('The session ended')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Open terminal' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    await waitFor(() => {
      expect(startSession).toHaveBeenCalledWith(1, 's1', [], null, undefined);
    });
  });

  it('says the session ended next to Resume once the shown session has ended', async () => {
    const update = renderPane([session()]);
    await screen.findByTestId('terminal-view');
    update([session({ state: 'ended' })]);
    expect(await screen.findByText('The session ended')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeDefined();
  });

  it('checks the session process again as soon as the terminal closes', async () => {
    renderPane([session()]);
    fireEvent.click(await screen.findByRole('button', { name: 'drop connection' }));
    await waitFor(() => {
      expect(getSessionProcess).toHaveBeenCalledTimes(2);
    });
  });

  it('asks nothing about the process of a session it does not show', () => {
    renderPane([session({ state: 'ended' })]);
    expect(getSessionProcess).not.toHaveBeenCalled();
    expect(screen.queryByText('The session ended')).toBeNull();
  });
});

describe('TerminalPane during the launch of a new session', () => {
  const request = { claudeArgs: [], profileId: null, telegramBot: true };

  function heldStart() {
    let finish: (value: { target: string; sessionId: null }) => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    startSession.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        finish = resolve;
        fail = reject;
      }),
    );
    return {
      finish: (target: string) => {
        finish({ target, sessionId: null });
      },
      fail,
    };
  }

  beforeEach(() => {
    startSession.mockReset();
    forgetCardLaunch(1);
    forgetCardLaunches();
    getLaunchStages.mockReset();
    getLaunchStages.mockResolvedValue({ stages: ['telegram', 'bot-father'] });
    getTerminalTheme.mockResolvedValue(recordedSystemTheme);
    getSessionProcess.mockResolvedValue({ state: 'running' });
    terminalMounts.sources = [];
    localStorage.clear();
  });

  const stepsOf = (list: HTMLElement) =>
    [...list.querySelectorAll('li')].map(
      (item) =>
        `${item.dataset['state'] ?? ''}${item.getAttribute('aria-current') === 'step' ? '*' : ''} ${item.textContent}`,
    );

  it('lists the stages of the launch with the current one marked, instead of Start', async () => {
    heldStart();
    void launchCardSession(1, request, 5);
    renderPane([]);
    const list = await screen.findByRole('list', { name: 'Starting the session' });
    await waitFor(() => {
      expect(stepsOf(list)).toEqual([
        'done Creating the card',
        'done Preparing a Telegram bot',
        'current* Creating a new bot in BotFather',
        'waiting Starting Claude Code',
      ]);
    });
    expect(list.querySelector('[data-state="current"] .launch-stage-spinner')).not.toBeNull();
    expect(screen.getByText('Closing this tab does not stop the launch.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Start session' })).toBeNull();
  });

  it('attaches the terminal of the session once the launch finishes', async () => {
    const start = heldStart();
    void launchCardSession(1, request, 5);
    renderPane([]);
    await screen.findByRole('list', { name: 'Starting the session' });
    await act(async () => {
      start.finish('tabline-1');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(terminalMounts.sources).toEqual([{ target: 'tabline-1' }]);
    });
    expect(screen.queryByRole('list', { name: 'Starting the session' })).toBeNull();
  });

  it('goes back to the Start view when a failed launch is dismissed', async () => {
    const start = heldStart();
    void launchCardSession(1, request, 5);
    renderPane([]);
    await screen.findByRole('list', { name: 'Starting the session' });
    await act(async () => {
      start.fail(new Error('tmux is not installed'));
      await Promise.resolve();
    });
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('list', { name: 'Starting the session' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Start session' })).toBeDefined();
  });

  it('shows why the launch failed at its stage and starts it again on Retry', async () => {
    const start = heldStart();
    void launchCardSession(1, request, 5);
    renderPane([]);
    const list = await screen.findByRole('list', { name: 'Starting the session' });
    await waitFor(() => {
      expect(stepsOf(list)).toContain('current* Creating a new bot in BotFather');
    });
    await act(async () => {
      start.fail(new Error('tmux is not installed'));
      await Promise.resolve();
    });
    expect((await screen.findByRole('alert')).textContent).toBe('tmux is not installed');
    expect(stepsOf(list)).toContain('failed Creating a new bot in BotFather');
    startSession.mockReturnValue(new Promise(() => undefined));
    const retry = screen.getByRole('button', { name: 'Retry' });
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(startSession).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  const planFile = {
    id: 7,
    sessionId: 's1',
    sessionTitle: null,
    name: 'plan.txt',
    dir: 'docs',
    path: '/work/site/docs/plan.txt',
    size: 8,
    exists: true,
    lastChangedAt: '2026-12-03T15:00:00.000Z',
    offered: false,
    title: null,
  };

  it('opens the preview of a file of the card that the terminal names', async () => {
    listCardFiles.mockResolvedValue([planFile]);
    fetchSessionFile.mockResolvedValue(new Blob(['The plan']));
    render(<TerminalPane cardId={1} sessions={[session()]} takeFocus visible openedByUser />);
    const name = await screen.findByRole('button', { name: 'docs/plan.txt' });
    await waitFor(() => {
      fireEvent.click(name);
      expect(screen.getByRole('dialog')).toBeDefined();
    });
    expect(await screen.findByText('The plan')).toBeDefined();
    expect(fetchSessionFile).toHaveBeenCalledWith(7);
  });

  it('does not ask for the files of a terminal that is out of sight', async () => {
    listCardFiles.mockClear();
    render(
      <TerminalPane cardId={1} sessions={[session()]} takeFocus visible={false} openedByUser />,
    );
    await screen.findByTestId('terminal-view');
    expect(listCardFiles).not.toHaveBeenCalled();
  });
});
