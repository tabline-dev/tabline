import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { startSession, getCard } = vi.hoisted(() => ({ startSession: vi.fn(), getCard: vi.fn() }));

const { changeListeners } = vi.hoisted(() => ({ changeListeners: new Set<() => void>() }));

vi.mock('../src/api/events.ts', () => ({
  onChange: (listener: () => void) => {
    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
    };
  },
}));
vi.mock('../src/api/client.ts', () => ({
  getCard,
  startSession,
  updateCard: vi.fn(),
  updateItem: vi.fn(),
  moveItem: vi.fn(),
  addItem: vi.fn(),
  addNote: vi.fn(),
}));
vi.mock('../src/components/TerminalView.tsx', () => ({
  TerminalView: () => <div data-testid="terminal-view" />,
}));

const { CardPanel } = await import('../src/components/CardPanel.tsx');

const view = {
  card: { id: 1, title: 'Card one', description: '', status: 'backlog' },
  project: { id: 1, name: 'proj', path: '/p' },
  items: [],
  notes: [],
  sessions: [],
};

function renderPanel(onClose = vi.fn()) {
  getCard.mockResolvedValue(view);
  render(<CardPanel cardId={1} onClose={onClose} />);
  return onClose;
}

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
};

describe('CardPanel tabs', () => {
  it('exposes a named tablist whose tabs control labelled tabpanels', async () => {
    renderPanel();
    const tablist = await screen.findByRole('tablist', { name: 'Card sections' });
    const tabs = screen.getAllByRole('tab');
    expect(tablist).toBeDefined();
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1]);
    for (const tab of tabs) {
      const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
      expect(panel?.getAttribute('role')).toBe('tabpanel');
      expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id);
    }
  });

  it('moves selection and focus with the arrow, Home and End keys', async () => {
    renderPanel();
    const [cardTab, terminalTab] = await screen.findAllByRole('tab');
    if (cardTab === undefined || terminalTab === undefined) throw new Error('missing tabs');
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 }));
    });
    fireEvent.keyDown(cardTab, { key: 'ArrowRight' });
    expect(terminalTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(terminalTab);
    expect(terminalTab.tabIndex).toBe(0);
    expect(cardTab.tabIndex).toBe(-1);
    fireEvent.keyDown(terminalTab, { key: 'ArrowRight' });
    expect(cardTab.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(cardTab, { key: 'ArrowLeft' });
    expect(terminalTab.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(terminalTab, { key: 'Home' });
    expect(cardTab.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(cardTab, { key: 'End' });
    expect(terminalTab.getAttribute('aria-selected')).toBe('true');
  });
});

describe('CardPanel terminal launch', () => {
  it('starts one session when Start is clicked twice quickly', async () => {
    startSession.mockReturnValue(new Promise(() => undefined));
    renderPanel();
    fireEvent.click(await screen.findByRole('tab', { name: 'Terminal' }));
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
    renderPanel();
    fireEvent.click(await screen.findByRole('tab', { name: 'Terminal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
    expect(await screen.findByTestId('terminal-view')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Start session' }).hasAttribute('disabled')).toBe(
      true,
    );
  });
});

describe('CardPanel terminal after the session ends', () => {
  it('keeps the terminal on screen until the user picks the next action', async () => {
    getCard.mockResolvedValue({ ...view, sessions: [runningSession] });
    render(<CardPanel cardId={1} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Terminal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    expect(screen.getByTestId('terminal-view')).toBeDefined();
    getCard.mockResolvedValue({
      ...view,
      sessions: [{ ...runningSession, state: 'ended' }],
    });
    act(() => {
      for (const listener of changeListeners) listener();
    });
    expect(await screen.findByRole('button', { name: 'Resume' })).toBeDefined();
    expect(screen.getByTestId('terminal-view')).toBeDefined();
  });
});

describe('CardPanel terminal across tab switches', () => {
  it('keeps the same terminal view mounted while the Card tab is shown', async () => {
    getCard.mockResolvedValue({ ...view, sessions: [runningSession] });
    render(<CardPanel cardId={1} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Terminal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    const mounted = screen.getByTestId('terminal-view');
    fireEvent.click(screen.getByRole('tab', { name: 'Card' }));
    expect(mounted.isConnected).toBe(true);
    expect(mounted.closest('[role="tabpanel"]')?.hasAttribute('hidden')).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
    expect(screen.getByTestId('terminal-view')).toBe(mounted);
  });
});

describe('CardPanel keyboard and focus', () => {
  it('names the card in an h2 and focuses it once loaded', async () => {
    renderPanel();
    const heading = await screen.findByRole('heading', { level: 2 });
    expect(heading.textContent).toBe('Card one');
    expect(screen.getByRole('heading', { level: 2, name: 'Card one' })).toBe(heading);
    await waitFor(() => {
      expect(document.activeElement).toBe(heading);
    });
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Plan',
      'Notes',
      'Sessions',
    ]);
  });

  it('closes on Escape pressed outside a field', async () => {
    const onClose = renderPanel();
    await screen.findByRole('heading', { level: 2 });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to the field being edited', async () => {
    const onClose = renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit title' }));
    const field = screen.getByRole('textbox', { name: 'title' });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves Escape to the terminal', async () => {
    const onClose = renderPanel();
    fireEvent.click(await screen.findByRole('tab', { name: 'Terminal' }));
    const terminal = document.createElement('section');
    terminal.className = 'terminal';
    const helper = document.createElement('div');
    terminal.append(helper);
    document.body.append(terminal);
    fireEvent.keyDown(helper, { key: 'Escape' });
    terminal.remove();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('announces loading with role status', () => {
    getCard.mockReturnValue(new Promise(() => undefined));
    render(<CardPanel cardId={1} onClose={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });
});
