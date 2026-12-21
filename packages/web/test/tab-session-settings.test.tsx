import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardSummary, Session } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  updateCard: vi.fn(() => Promise.resolve({})),
  pauseSession: vi.fn(() => Promise.resolve({})),
  endSession: vi.fn(() => Promise.resolve({})),
  setSessionIcon: vi.fn(() => Promise.resolve({})),
  setSessionClaudeArgs: vi.fn(() => Promise.resolve({})),
  getTelegramStatus: vi.fn(() => new Promise(() => undefined)),
  getSessionTelegram: vi.fn(() => new Promise(() => undefined)),
  getSessionProxy: vi.fn(() => new Promise(() => undefined)),
}));

vi.mock('../src/api/client.ts', () => client);

const { EditorTabs } = await import('../src/components/EditorTabs.tsx');

const runningSession = {
  id: 's1',
  projectId: 1,
  cardId: 1,
  state: 'working',
  startedAt: '2026-11-27T10:00:00.000Z',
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
  icon: null,
  claudeArgs: ['--model', 'opus', '--append-system-prompt', 'Be brief'],
} as unknown as Session;

function summaryOf(
  cardId: number,
  title: string,
  latestSession: Session | null,
  currentSession: Session | null = latestSession,
): CardSummary {
  return {
    card: {
      id: cardId,
      projectId: 1,
      title,
      description: '',
      status: 'in_progress',
      createdBy: 'user',
      createdAt: '2026-11-27T10:00:00.000Z',
      updatedAt: '2026-11-27T10:00:00.000Z',
      autoSend: cardId === 2,
      pauseAtPercent: null,
    },
    projectName: 'api',
    doneCount: 0,
    itemCount: 0,
    recentDoneSteps: [],
    latestDoneSteps: [],
    nextSteps: [],
    openStepCount: 0,
    pausedStepCount: 0,
    lastNote: null,
    latestSession,
    currentSession,
  };
}

const onSessionRefusal = vi.fn();

function renderTabs(summary: CardSummary = summaryOf(1, 'Rate limiter', runningSession)) {
  render(
    <EditorTabs
      tabs={[
        {
          cardId: 1,
          title: 'Rate limiter',
          projectName: 'api',
          group: 'working',
          summary,
        },
        {
          cardId: 2,
          title: 'Dark theme',
          projectName: 'api',
          group: null,
          summary: summaryOf(2, 'Dark theme', null),
        },
      ]}
      activeCardId={1}
      panelId="card-editor"
      onActivate={vi.fn()}
      onClose={vi.fn()}
      onAddSession={vi.fn()}
      onMove={vi.fn()}
      onSessionRefusal={onSessionRefusal}
    />,
  );
}

const argumentsField = () =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Claude arguments' });

const gearOf = (title: string) =>
  screen.getByRole('button', { name: `Session settings of ${title}` });

describe('session settings on an editor tab', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockClear();
    onSessionRefusal.mockClear();
  });

  it('puts the gear of each card on its tab, just before the close button', () => {
    renderTabs();
    const tab = gearOf('Rate limiter').closest<HTMLElement>('.editor-tab');
    if (tab === null) throw new Error('no tab');
    const buttons = within(tab).getAllByRole('button');
    expect(buttons.at(-2)).toBe(gearOf('Rate limiter'));
    expect(buttons.at(-1)?.getAttribute('aria-label')).toBe('Close Rate limiter');
    expect(tab.classList.contains('editor-tab-active')).toBe(true);
  });

  it('keeps the Auto-send mark on the gear of a card that sends new steps by itself', () => {
    renderTabs();
    expect(gearOf('Dark theme').querySelector('.pane-button-mark')).not.toBeNull();
    expect(gearOf('Rate limiter').querySelector('.pane-button-mark')).toBeNull();
  });

  it('turns on sending new steps automatically from the session settings', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('switch', { name: 'Auto-send' }));
    expect(client.updateCard).toHaveBeenCalledWith(1, { autoSend: true });
  });

  it('sets the pause threshold of the card from the session settings', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('switch', { name: 'Pause when usage reaches' }));
    expect(client.updateCard).toHaveBeenCalledWith(1, { pauseAtPercent: 80 });
  });

  it('pauses the running session of the card', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('button', { name: 'Pause now' }));
    expect(client.pauseSession).toHaveBeenCalledWith('s1');
  });

  it('ends the running session from the session settings once confirmed', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('button', { name: 'End session' }));
    expect(client.endSession).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, end session' }));
    expect(client.endSession).toHaveBeenCalledWith('s1');
  });

  it('offers no End session or Pause now without a live session', async () => {
    renderTabs(summaryOf(1, 'Rate limiter', null));
    await userEvent.click(gearOf('Rate limiter'));
    expect(screen.getByRole('button', { name: 'End session' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Pause now' })).toHaveProperty('disabled', true);
  });

  it('shows why the board refused to pause the session', async () => {
    client.pauseSession.mockRejectedValueOnce(
      new Error('The session pane runs another program, so the board left it alone'),
    );
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('button', { name: 'Pause now' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => {
      expect(onSessionRefusal).toHaveBeenCalledWith(
        'The session pane runs another program, so the board left it alone',
      );
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('pauses a live older session when a newer session of the card has ended', async () => {
    const endedNewer = {
      ...runningSession,
      id: 's2',
      state: 'ended',
      startedAt: '2026-11-27T10:05:00.000Z',
      tmuxTarget: null,
      tmuxSocket: null,
    } as Session;
    renderTabs(summaryOf(1, 'Rate limiter', endedNewer, runningSession));
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('button', { name: 'Pause now' }));
    expect(client.pauseSession).toHaveBeenCalledWith('s1');
  });

  it('keeps the gear out of the tab order, like the close button', () => {
    renderTabs();
    expect(gearOf('Rate limiter').tabIndex).toBe(-1);
  });

  it('shows a failed change of the settings in the same toast', async () => {
    client.updateCard.mockRejectedValueOnce(new Error('offline'));
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('switch', { name: 'Auto-send' }));
    await waitFor(() => {
      expect(onSessionRefusal).toHaveBeenCalledWith('offline');
    });
  });

  it('renames the card of the tab from the Name field', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'Token bucket{Enter}');
    expect(client.updateCard).toHaveBeenCalledWith(1, { title: 'Token bucket' });
  });

  it('gives the session of the card the picked icon', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('button', { name: 'Change icon' }));
    await userEvent.click(screen.getByRole('button', { name: 'Icon 2 🧪' }));
    expect(client.setSessionIcon).toHaveBeenCalledWith('s1', '🧪');
  });

  it('sets the icon of the last session when the card has none running', async () => {
    const ended = { ...runningSession, state: 'ended' } as Session;
    renderTabs(summaryOf(1, 'Rate limiter', ended, null));
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('button', { name: 'Change icon' }));
    await userEvent.click(screen.getByRole('button', { name: 'Icon 1 🚀' }));
    expect(client.setSessionIcon).toHaveBeenCalledWith('s1', '🚀');
  });

  it('shows the Claude arguments of the session and when they apply', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    expect(argumentsField().value).toBe(`--model opus --append-system-prompt 'Be brief'`);
    expect(
      screen.getByText('Applies the next time the session starts (Restart / Resume).'),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'Save arguments' })).toHaveProperty('disabled', true);
  });

  it('saves edited Claude arguments of the session', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.clear(argumentsField());
    await userEvent.type(argumentsField(), '--model sonnet --name "two words"');
    await userEvent.click(screen.getByRole('button', { name: 'Save arguments' }));
    expect(client.setSessionClaudeArgs).toHaveBeenCalledWith('s1', [
      '--model',
      'sonnet',
      '--name',
      'two words',
    ]);
  });

  it('saves the Claude arguments with Enter', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.clear(argumentsField());
    await userEvent.type(argumentsField(), '--verbose{Enter}');
    expect(client.setSessionClaudeArgs).toHaveBeenCalledWith('s1', ['--verbose']);
  });

  it('refuses to save Claude arguments it cannot read and says why', async () => {
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.type(argumentsField(), ' --continue');
    expect(
      screen.getByText('The board resumes and continues sessions itself; remove --continue'),
    ).toBeDefined();
    expect(argumentsField().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('button', { name: 'Save arguments' })).toHaveProperty('disabled', true);
    await userEvent.type(argumentsField(), '{Enter}');
    expect(client.setSessionClaudeArgs).not.toHaveBeenCalled();
  });

  it('shows why the board refused the Claude arguments', async () => {
    client.setSessionClaudeArgs.mockRejectedValueOnce(new Error('Session s1 is not known'));
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.type(argumentsField(), ' --verbose{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe('Session s1 is not known');
  });

  it('says when the board does not know how the session was started', async () => {
    renderTabs(summaryOf(1, 'Rate limiter', { ...runningSession, claudeArgs: null }));
    await userEvent.click(gearOf('Rate limiter'));
    expect(argumentsField().value).toBe('');
    expect(
      screen.getByText(
        'The board does not know the arguments this session started with. Applies the next time the session starts (Restart / Resume).',
      ),
    ).toBeDefined();
  });

  it('offers no icon on a card that never had a session', async () => {
    renderTabs(summaryOf(1, 'Rate limiter', null));
    await userEvent.click(gearOf('Rate limiter'));
    expect(screen.queryByRole('group', { name: 'Ready icons' })).toBeNull();
  });
});
