import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardSummary, Session } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  updateCard: vi.fn(() => Promise.resolve({})),
  pauseSession: vi.fn(() => Promise.resolve({})),
  endSession: vi.fn(() => Promise.resolve({})),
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
  tmuxTarget: 'trk-1',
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
} as unknown as Session;

function summaryOf(cardId: number, title: string, latestSession: Session | null): CardSummary {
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
    latestSession,
  };
}

function renderTabs(latestSession: Session | null = runningSession) {
  render(
    <EditorTabs
      tabs={[
        {
          cardId: 1,
          title: 'Rate limiter',
          projectName: 'api',
          group: 'working',
          summary: summaryOf(1, 'Rate limiter', latestSession),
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
    />,
  );
}

const gearOf = (title: string) =>
  screen.getByRole('button', { name: `Session settings of ${title}` });

describe('session settings on an editor tab', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockClear();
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
    await userEvent.click(screen.getByRole('checkbox', { name: 'Pause when usage reaches' }));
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
    renderTabs(null);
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
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The session pane runs another program, so the board left it alone',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a failed change of the settings in the same toast', async () => {
    client.updateCard.mockRejectedValueOnce(new Error('offline'));
    renderTabs();
    await userEvent.click(gearOf('Rate limiter'));
    await userEvent.click(screen.getByRole('switch', { name: 'Auto-send' }));
    expect((await screen.findByRole('alert')).textContent).toBe('offline');
  });
});
