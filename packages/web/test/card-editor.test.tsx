import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getCard: vi.fn(),
  updateCard: vi.fn(),
  updateItem: vi.fn(),
  moveItem: vi.fn(),
  addItem: vi.fn(),
  addNote: vi.fn(),
  deleteItem: vi.fn(),
  restoreItem: vi.fn(),
  deleteNote: vi.fn(),
  restoreNote: vi.fn(),
  startSession: vi.fn(),
  listSessionCopies: vi.fn(() => Promise.resolve({ copies: [] })),
  getSessionProcess: vi.fn(() => Promise.resolve({ state: 'running' })),
  continueSession: vi.fn(),
  sendSteps: vi.fn(),
  pauseSession: vi.fn(),
  unpauseSession: vi.fn(),
  endSession: vi.fn(),
}));

vi.mock('../src/api/events.ts', () => ({ onChange: () => () => undefined }));
vi.mock('../src/api/client.ts', () => client);
vi.mock('../src/components/TerminalView.tsx', () => ({
  TerminalView: ({ focusOnMount }: { focusOnMount: boolean }) => (
    <div data-testid="terminal-view" data-focus-on-mount={String(focusOnMount)} />
  ),
}));

const { CardEditor } = await import('../src/components/CardEditor.tsx');

const view = {
  card: { id: 1, title: 'Card one', description: '', status: 'backlog', pauseAtPercent: null },
  project: { id: 1, name: 'proj', path: '/p' },
  items: [],
  notes: [],
  sessions: [] as unknown[],
};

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
};

function renderEditor(overrides: Partial<typeof view> = {}, focusOnLoad = true) {
  client.getCard.mockResolvedValue({ ...view, ...overrides });
  const onMissing = vi.fn();
  render(
    <CardEditor cardId={1} focusOnLoad={focusOnLoad} visible openedByUser onMissing={onMissing} />,
  );
  return onMissing;
}

const heading = () => screen.findByRole('heading', { level: 2, name: 'Card one' });

describe('CardEditor', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    localStorage.clear();
    client.updateCard.mockResolvedValue(view);
    client.addItem.mockResolvedValue(view);
    client.addNote.mockResolvedValue(view);
  });

  it('shows the project folder name without the card number, with the path as tooltip', async () => {
    renderEditor();
    await heading();
    const origin = screen.getByText('proj');
    expect(origin.title).toBe('/p');
    expect(screen.queryByText(/#1/)).toBeNull();
  });

  it('saves an edited title through updateCard', async () => {
    renderEditor();
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Edit title' }));
    const field = screen.getByRole('textbox', { name: 'title' });
    await userEvent.clear(field);
    await userEvent.type(field, 'Renamed{Enter}');
    expect(client.updateCard).toHaveBeenCalledWith(1, { title: 'Renamed' });
  });

  it('saves a chosen status through updateCard', async () => {
    renderEditor();
    await heading();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'done');
    expect(client.updateCard).toHaveBeenCalledWith(1, { status: 'done' });
  });

  it('adds a plan step through addItem', async () => {
    renderEditor();
    await heading();
    await userEvent.type(screen.getByRole('textbox', { name: 'New step' }), 'Write tests{Enter}');
    expect(client.addItem).toHaveBeenCalledWith(1, 'Write tests');
  });

  it('adds a note through addNote', async () => {
    renderEditor();
    await heading();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'Seen on iOS');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(client.addNote).toHaveBeenCalledWith(1, 'Seen on iOS');
  });

  it('deletes a step and brings it back from the Undo toast', async () => {
    client.deleteItem.mockResolvedValue(view);
    client.restoreItem.mockResolvedValue(view);
    renderEditor({
      items: [
        { id: 7, cardId: 1, position: 1, text: 'Patch', done: false, doneAt: null, doneBy: null },
      ] as never[],
    });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Delete step Patch' }));
    expect(client.deleteItem).toHaveBeenCalledWith(1, 7);
    const undo = await screen.findByRole('button', { name: 'Undo delete' });
    expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(
      'Step deleted',
    );
    await userEvent.click(undo);
    expect(client.restoreItem).toHaveBeenCalledWith(1, 7);
    await waitFor(() => {
      expect(screen.queryByText('Step deleted')).toBeNull();
    });
  });

  it('moves focus to Undo inside the Card pane after a step is deleted', async () => {
    client.deleteItem.mockResolvedValue(view);
    renderEditor({
      items: [
        { id: 7, cardId: 1, position: 1, text: 'Patch', done: false, doneAt: null, doneBy: null },
      ] as never[],
    });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Delete step Patch' }));
    const undo = await screen.findByRole('button', { name: 'Undo delete' });
    await waitFor(() => {
      expect(document.activeElement).toBe(undo);
    });
    expect(screen.getByRole('region', { name: 'Card pane' }).contains(undo)).toBe(true);
  });

  it('deletes a note and brings it back from the Undo toast', async () => {
    client.deleteNote.mockResolvedValue(view);
    client.restoreNote.mockResolvedValue(view);
    renderEditor({
      notes: [
        { id: 9, cardId: 1, author: 'user', body: 'Old', createdAt: '2026-11-27T10:00:00.000Z' },
      ] as never[],
    });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    expect(client.deleteNote).toHaveBeenCalledWith(1, 9);
    await userEvent.click(await screen.findByRole('button', { name: 'Undo delete' }));
    expect(client.restoreNote).toHaveBeenCalledWith(1, 9);
  });

  it('sends every open step from the Plan heading and says a working session queued them', async () => {
    client.sendSteps.mockResolvedValue({ queued: true });
    renderEditor({
      sessions: [runningSession],
      items: [
        { id: 7, cardId: 1, position: 1, text: 'Patch', done: false, doneAt: null, doneBy: null },
      ] as never[],
    });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Send open steps' }));
    expect(client.sendSteps).toHaveBeenCalledWith(1, []);
    expect(await screen.findByText('Queued for the session')).toBeDefined();
  });

  it('keeps steps from being sent while the session is paused and says why', async () => {
    renderEditor({
      sessions: [{ ...runningSession, state: 'paused', pauseReason: 'manual' }],
      items: [
        { id: 7, cardId: 1, position: 1, text: 'Patch', done: false, doneAt: null, doneBy: null },
      ] as never[],
    });
    await heading();
    const send = screen.getByRole('button', { name: 'Send open steps' });
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(send.title).toBe('The session is paused; resume it first');
    await userEvent.click(send);
    expect(client.sendSteps).not.toHaveBeenCalled();
  });

  it('sends one step from its row', async () => {
    client.sendSteps.mockResolvedValue({ queued: false });
    renderEditor({
      sessions: [runningSession],
      items: [
        { id: 7, cardId: 1, position: 1, text: 'Patch', done: false, doneAt: null, doneBy: null },
      ] as never[],
    });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Send step Patch to the session' }));
    expect(client.sendSteps).toHaveBeenCalledWith(1, [7]);
    expect(await screen.findByText('Sent to the session')).toBeDefined();
  });

  it('keeps Send open steps unavailable until a session is live', async () => {
    renderEditor({
      items: [
        { id: 7, cardId: 1, position: 1, text: 'Patch', done: false, doneAt: null, doneBy: null },
      ] as never[],
    });
    await heading();
    const send = screen.getByRole('button', { name: 'Send open steps' });
    expect(send.getAttribute('aria-disabled')).toBe('true');
    expect(send.title).toBe('Start or open the session first');
    await userEvent.click(send);
    expect(client.sendSteps).not.toHaveBeenCalled();
  });

  it('turns on sending new steps automatically from the session settings', async () => {
    renderEditor();
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Session settings' }));
    await userEvent.click(screen.getByRole('switch', { name: 'Auto-send' }));
    expect(client.updateCard).toHaveBeenCalledWith(1, { autoSend: true });
  });

  it('ends the running session from the session settings once confirmed', async () => {
    client.endSession.mockResolvedValue(runningSession);
    renderEditor({ sessions: [runningSession] });
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Session settings' }));
    await userEvent.click(screen.getByRole('button', { name: 'End session' }));
    expect(client.endSession).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, end session' }));
    expect(client.endSession).toHaveBeenCalledWith(runningSession.id);
  });

  it('offers no End session without a live session', async () => {
    renderEditor();
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Session settings' }));
    expect(screen.getByRole('button', { name: 'End session' })).toHaveProperty('disabled', true);
  });

  it('sets the pause threshold of the card from the session settings', async () => {
    renderEditor();
    await heading();
    await userEvent.click(screen.getByRole('button', { name: 'Session settings' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Pause when usage reaches' }));
    expect(client.updateCard).toHaveBeenCalledWith(1, { pauseAtPercent: 80 });
  });

  it('shows the alert when saving the status fails', async () => {
    client.updateCard.mockRejectedValue(new Error('The server answered 500'));
    renderEditor();
    await heading();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'done');
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
  });

  it('shows the alert when adding a note fails', async () => {
    client.addNote.mockRejectedValue(new Error('offline'));
    renderEditor();
    await heading();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect((await screen.findByRole('alert')).textContent).toBe('offline');
  });

  it('shows the card and the terminal side by side in their own panes', async () => {
    renderEditor();
    await heading();
    const cardPane = screen.getByRole('region', { name: 'Card pane' });
    const terminalPane = screen.getByRole('region', { name: 'Terminal pane' });
    expect(
      within(cardPane)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Plan', 'Notes']);
    expect(within(cardPane).getByText('Sessions (0)')).toBeDefined();
    expect(within(terminalPane).getByRole('button', { name: 'Start session' })).toBeDefined();
  });

  it('focuses the card heading once loaded', async () => {
    renderEditor();
    const loaded = await heading();
    await waitFor(() => {
      expect(document.activeElement).toBe(loaded);
    });
  });

  it('leaves the focus alone when opened without taking focus', async () => {
    renderEditor({}, false);
    await heading();
    expect(document.activeElement).toBe(document.body);
  });

  it('gives the focus to the terminal instead of the heading when it attaches by itself', async () => {
    renderEditor({ sessions: [runningSession] });
    const terminal = await screen.findByTestId('terminal-view');
    expect(terminal.dataset['focusOnMount']).toBe('true');
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { level: 2 }));
  });

  it('attaches the terminal without focusing it when opened without taking focus', async () => {
    renderEditor({ sessions: [runningSession] }, false);
    const terminal = await screen.findByTestId('terminal-view');
    expect(terminal.dataset['focusOnMount']).toBe('false');
  });

  it('focuses the heading when the card pane is maximized over a terminal that attaches', async () => {
    localStorage.setItem('tracker.paneLayout', JSON.stringify({ maximized: 'card' }));
    renderEditor({ sessions: [runningSession] });
    const loaded = await heading();
    await waitFor(() => {
      expect(document.activeElement).toBe(loaded);
    });
    expect(screen.getByTestId('terminal-view').dataset['focusOnMount']).toBe('false');
  });

  it('stays open when Escape is pressed outside a field', async () => {
    const onMissing = renderEditor();
    await heading();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByRole('heading', { level: 2, name: 'Card one' })).toBeDefined();
    expect(onMissing).not.toHaveBeenCalled();
  });

  it('announces loading with role status', () => {
    client.getCard.mockReturnValue(new Promise(() => undefined));
    render(<CardEditor cardId={1} focusOnLoad visible openedByUser onMissing={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });

  it('reports a card the server no longer has', async () => {
    client.getCard.mockRejectedValue(Object.assign(new Error('No card 1'), { status: 404 }));
    const onMissing = vi.fn();
    render(<CardEditor cardId={1} focusOnLoad visible openedByUser onMissing={onMissing} />);
    await waitFor(() => {
      expect(onMissing).toHaveBeenCalledTimes(1);
    });
  });

  it('shows other load failures without closing', async () => {
    client.getCard.mockRejectedValue(
      Object.assign(new Error('The server answered 500'), { status: 500 }),
    );
    const onMissing = vi.fn();
    render(<CardEditor cardId={1} focusOnLoad visible openedByUser onMissing={onMissing} />);
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
    expect(onMissing).not.toHaveBeenCalled();
  });
});
