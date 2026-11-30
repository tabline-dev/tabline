import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getCard: vi.fn(),
  updateCard: vi.fn(),
  updateItem: vi.fn(),
  moveItem: vi.fn(),
  addItem: vi.fn(),
  addNote: vi.fn(),
  startSession: vi.fn(),
}));
const terminalMounts = vi.hoisted(() => ({ count: 0 }));

vi.mock('../src/api/events.ts', () => ({ onChange: () => () => undefined }));
vi.mock('../src/api/client.ts', () => client);
vi.mock('../src/components/TerminalView.tsx', () => ({
  TerminalView: () => {
    useEffect(() => {
      terminalMounts.count += 1;
    }, []);
    return <div data-testid="terminal-view" />;
  },
}));

const { CardPanel } = await import('../src/components/CardPanel.tsx');

const view = {
  card: { id: 1, title: 'Card one', description: '', status: 'backlog' },
  project: { id: 1, name: 'proj', path: '/p' },
  items: [],
  notes: [],
  sessions: [],
};

const workingSession = {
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

async function renderPanel(overrides: Partial<typeof view> = {}) {
  client.getCard.mockResolvedValue({ ...view, ...overrides });
  render(<CardPanel cardId={1} onClose={vi.fn()} />);
  await screen.findByRole('heading', { level: 2, name: 'Card one' });
}

describe('CardPanel wiring', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    terminalMounts.count = 0;
    client.updateCard.mockResolvedValue(view);
    client.addItem.mockResolvedValue(view);
    client.addNote.mockResolvedValue(view);
  });

  it('saves an edited title through updateCard', async () => {
    await renderPanel();
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    const field = screen.getByRole('textbox', { name: 'title' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Renamed{Enter}');
    expect(client.updateCard).toHaveBeenCalledWith(1, { title: 'Renamed' });
  });

  it('saves a chosen status through updateCard', async () => {
    await renderPanel();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'done');
    expect(client.updateCard).toHaveBeenCalledWith(1, { status: 'done' });
  });

  it('adds a plan step through addItem', async () => {
    await renderPanel();
    await userEvent.type(screen.getByRole('textbox', { name: 'New step' }), 'Write tests{Enter}');
    expect(client.addItem).toHaveBeenCalledWith(1, 'Write tests');
  });

  it('adds a note through addNote', async () => {
    await renderPanel();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'Seen on iOS');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(client.addNote).toHaveBeenCalledWith(1, 'Seen on iOS');
  });

  it('shows the alert when saving the status fails', async () => {
    client.updateCard.mockRejectedValue(new Error('The server answered 500'));
    await renderPanel();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'done');
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
  });

  it('shows the alert when adding a note fails', async () => {
    client.addNote.mockRejectedValue(new Error('offline'));
    await renderPanel();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect((await screen.findByRole('alert')).textContent).toBe('offline');
  });

  it('shows the start failure on the Terminal tab', async () => {
    client.startSession.mockRejectedValue(new Error('tmux is not installed'));
    await renderPanel();
    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start session' }));
    expect((await screen.findByRole('alert')).textContent).toBe('tmux is not installed');
  });

  it('mounts a fresh terminal view each time Open terminal is clicked', async () => {
    await renderPanel({ sessions: [workingSession] } as Partial<typeof view>);
    fireEvent.click(screen.getByRole('tab', { name: 'Terminal' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    await waitFor(() => {
      expect(terminalMounts.count).toBe(1);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    await waitFor(() => {
      expect(terminalMounts.count).toBe(2);
    });
    expect(screen.getAllByTestId('terminal-view')).toHaveLength(1);
  });
});
