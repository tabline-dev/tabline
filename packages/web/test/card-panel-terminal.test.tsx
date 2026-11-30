import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { startSession, getCard } = vi.hoisted(() => ({ startSession: vi.fn(), getCard: vi.fn() }));

vi.mock('../src/api/events.ts', () => ({ onChange: () => () => undefined }));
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

function renderPanel() {
  getCard.mockResolvedValue(view);
  render(<CardPanel cardId={1} onClose={vi.fn()} />);
}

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
