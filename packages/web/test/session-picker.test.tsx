import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Project, SessionSummary } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionSummaryOf } from './session-summaries.ts';

const client = vi.hoisted(() => ({
  createCardForSession: vi.fn(),
  addProject: vi.fn(),
  createCard: vi.fn(),
  updateCard: vi.fn(),
  startSession: vi.fn(),
  deleteEmptyCard: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { SessionPicker } = await import('../src/components/SessionPicker.tsx');

const sessions: SessionSummary[] = [
  sessionSummaryOf('loose', {
    state: 'waiting_for_you',
    lastMessage: 'May I delete the cache?\nIt is 2 GB',
    projectName: 'infra',
    lastActivityAt: '2026-12-02T11:55:00.000Z',
  }),
  sessionSummaryOf('in-tab', { cardId: 1, cardTitle: 'Open already', state: 'working' }),
  sessionSummaryOf('hidden-card', {
    cardId: 2,
    cardTitle: 'Rate limiter',
    projectName: 'api',
    lastActivityAt: '2026-12-02T09:00:00.000Z',
  }),
  sessionSummaryOf('silent', { projectName: 'web', lastActivityAt: '2026-11-30T12:00:00.000Z' }),
  sessionSummaryOf('named', {
    projectName: 'tracker',
    projectPath: '/home/someone/Projects/tracker',
    title: 'Трекер для агент-сессий',
    lastMessage: 'Shall I push?',
    lastActivityAt: '2026-11-29T12:00:00.000Z',
  }),
];

interface PickerOptions {
  readonly sessions?: readonly SessionSummary[] | null;
  readonly openCardIds?: readonly number[];
  readonly highlightedSessionId?: string | null;
  readonly failure?: string | null;
  readonly projects?: readonly Project[] | null;
  readonly defaultFolder?: string;
}

const knownProjects: readonly Project[] = [
  { id: 1, name: 'alpha', path: '/work/alpha' },
  { id: 2, name: 'beta', path: '/work/beta' },
];

function renderPicker(options: PickerOptions = {}) {
  const onOpenCard = vi.fn();
  const onClose = vi.fn();
  render(
    <SessionPicker
      sessions={options.sessions === undefined ? sessions : options.sessions}
      openCardIds={options.openCardIds ?? [1]}
      highlightedSessionId={options.highlightedSessionId ?? null}
      failure={options.failure ?? null}
      projects={options.projects === undefined ? knownProjects : options.projects}
      defaultFolder={options.defaultFolder ?? '/work/beta'}
      onOpenCard={onOpenCard}
      onClose={onClose}
    />,
  );
  return { onOpenCard, onClose };
}

const input = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Find a session' });
const optionNames = () => screen.getAllByRole('option').map((option) => option.textContent);
const activeOption = () => {
  const id = input().getAttribute('aria-activedescendant');
  return id === null ? null : document.getElementById(id);
};

describe('SessionPicker', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens as a dialog with a focused search field', () => {
    renderPicker();
    expect(screen.getByRole('dialog', { name: 'Add a session' })).toBeDefined();
    expect(document.activeElement).toBe(input());
  });

  it('lists the live sessions not shown in a tab by title, full path and time since activity, without states', () => {
    renderPicker();
    expect(optionNames()).toEqual([
      'May I delete the cache?, /work/infra, 5 min ago',
      'Rate limiter, /work/api, 3 h ago',
      'New session, /work/web, 2 d ago',
      'Трекер для агент-сессий, /home/someone/Projects/tracker, 3 d ago',
    ]);
    expect(screen.getByRole('option', { name: 'Rate limiter, /work/api, 3 h ago' })).toBeDefined();
    expect(document.querySelector('.session-indicator')).toBeNull();
    expect(screen.queryByText(/needs you|working|idle/i)).toBeNull();
  });

  it('marks a paused session with the pause icon', () => {
    renderPicker({
      sessions: [sessionSummaryOf('held', { state: 'paused', title: 'Held', projectPath: '/w' })],
    });
    const [option] = screen.getAllByRole('option');
    expect(option?.querySelector('.indicator-paused')).not.toBeNull();
    expect(option?.textContent).toContain('paused');
  });

  it('filters the sessions by title and folder', async () => {
    renderPicker();
    await userEvent.type(input(), 'api');
    expect(optionNames()).toEqual(['Rate limiter, /work/api, 3 h ago']);
    await userEvent.clear(input());
    await userEvent.type(input(), 'агент');
    expect(optionNames()).toEqual([
      'Трекер для агент-сессий, /home/someone/Projects/tracker, 3 d ago',
    ]);
  });

  it('says so when no session matches the search', async () => {
    renderPicker();
    await userEvent.type(input(), 'zzz');
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.getByText('No matching sessions')).toBeDefined();
  });

  it('opens the card of a session that has one', async () => {
    const { onOpenCard } = renderPicker();
    await userEvent.click(screen.getByRole('option', { name: /Rate limiter/ }));
    expect(onOpenCard).toHaveBeenCalledWith(2);
    expect(client.createCardForSession).not.toHaveBeenCalled();
  });

  it('creates a card for a session without one and opens it', async () => {
    client.createCardForSession.mockResolvedValue({ card: { id: 9 } });
    const { onOpenCard } = renderPicker();
    await userEvent.type(input(), '{Enter}');
    expect(client.createCardForSession).toHaveBeenCalledWith('loose');
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(9);
    });
  });

  it('shows why a card could not be made for a session', async () => {
    client.createCardForSession.mockRejectedValue(new Error('Session is gone'));
    const { onOpenCard } = renderPicker();
    await userEvent.click(screen.getByRole('option', { name: /May I delete/ }));
    expect((await screen.findByRole('alert')).textContent).toBe('Session is gone');
    expect(onOpenCard).not.toHaveBeenCalled();
  });

  it('starts on the highlighted session and moves with the arrow keys', async () => {
    renderPicker({ highlightedSessionId: 'silent' });
    expect(activeOption()?.textContent).toContain('New session');
    await userEvent.keyboard('{ArrowDown}');
    expect(activeOption()?.textContent).toContain('Трекер для агент-сессий');
  });

  it('says how to start a session when no other session is live', () => {
    renderPicker({ sessions: [sessionSummaryOf('in-tab', { cardId: 1 })] });
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.getByText(/No other live sessions\./).textContent).toBe(
      'No other live sessions. Start one with trk run in a project, or open a card with Ctrl+K.',
    );
  });

  it('says it is loading until the sessions arrive', () => {
    renderPicker({ sessions: null });
    expect(screen.getByText('Loading…')).toBeDefined();
  });

  it('says why the sessions could not be loaded instead of loading forever', () => {
    renderPicker({ sessions: null, failure: 'The server answered 500' });
    expect(screen.getByRole('alert').textContent).toBe(
      'Could not load the sessions: The server answered 500',
    );
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  it('closes on Escape', async () => {
    const { onClose } = renderPicker();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('SessionPicker new session form', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    client.createCard.mockResolvedValue({ card: { id: 12 } });
    client.updateCard.mockResolvedValue({ card: { id: 12 } });
    client.startSession.mockResolvedValue({ target: 'trk-12' });
  });

  const folder = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Folder' });
  const name = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Session name' });
  const start = () => screen.getByRole('button', { name: 'Start' });
  const openForm = () => userEvent.click(screen.getByRole('button', { name: 'New session' }));

  it('offers New session above the search field, even with sessions listed', () => {
    renderPicker();
    const button = screen.getByRole('button', { name: 'New session' });
    expect(button.compareDocumentPosition(input())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('asks for a folder, suggested from the projects, and a name, focusing the name', async () => {
    renderPicker();
    await openForm();
    expect(screen.queryByRole('combobox', { name: 'Find a session' })).toBeNull();
    expect(folder().value).toBe('/work/beta');
    const suggestions = folder().list;
    expect([...(suggestions?.options ?? [])].map((option) => option.value)).toEqual([
      '/work/alpha',
      '/work/beta',
    ]);
    expect(document.activeElement).toBe(name());
  });

  it('asks for a session name and a folder before starting', async () => {
    renderPicker({ defaultFolder: '' });
    await openForm();
    await userEvent.click(start());
    expect(screen.getByRole('alert').textContent).toBe('Name the session.');
    await userEvent.type(name(), 'Fix login');
    await userEvent.click(start());
    expect(screen.getByRole('alert').textContent).toBe('Choose a folder.');
    expect(client.createCard).not.toHaveBeenCalled();
  });

  it('starts a session on a new in-progress card in a known folder and opens its tab', async () => {
    const { onOpenCard } = renderPicker();
    await openForm();
    await userEvent.type(name(), '  Fix login ');
    await userEvent.click(start());
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(client.addProject).not.toHaveBeenCalled();
    expect(client.createCard).toHaveBeenCalledWith({ projectId: 2, title: 'Fix login' });
    expect(client.updateCard).toHaveBeenCalledWith(12, { status: 'in_progress' });
    expect(client.startSession).toHaveBeenCalledWith(12, null);
  });

  it('adds a folder that is not a project yet before making the card', async () => {
    client.addProject.mockResolvedValue({ id: 7, name: 'gamma', path: '/work/gamma' });
    const { onOpenCard } = renderPicker();
    await openForm();
    await userEvent.clear(folder());
    await userEvent.type(folder(), '/work/gamma');
    await userEvent.type(name(), 'Spike{Enter}');
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(client.addProject).toHaveBeenCalledWith('/work/gamma');
    expect(client.createCard).toHaveBeenCalledWith({ projectId: 7, title: 'Spike' });
  });

  it('makes one card when Start is pressed twice', async () => {
    let finishStart: (value: { target: string }) => void = () => undefined;
    client.startSession.mockReturnValue(
      new Promise((resolve) => {
        finishStart = resolve;
      }),
    );
    const { onOpenCard } = renderPicker();
    await openForm();
    await userEvent.type(name(), 'Twice');
    fireEvent.click(start());
    fireEvent.click(start());
    await waitFor(() => {
      expect(client.startSession).toHaveBeenCalledOnce();
    });
    await act(async () => {
      finishStart({ target: 'trk-12' });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledOnce();
    });
    expect(client.createCard).toHaveBeenCalledOnce();
  });

  it('shows why the start failed and removes the card it made', async () => {
    client.startSession.mockRejectedValueOnce(new Error('tmux is not installed'));
    client.deleteEmptyCard.mockResolvedValue(undefined);
    const { onOpenCard } = renderPicker();
    await openForm();
    await userEvent.type(name(), 'Retry');
    await userEvent.click(start());
    expect((await screen.findByRole('alert')).textContent).toBe('tmux is not installed');
    expect(client.deleteEmptyCard).toHaveBeenCalledWith(12);
    expect(onOpenCard).not.toHaveBeenCalled();
    await userEvent.click(start());
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(12);
    });
    expect(client.createCard).toHaveBeenCalledTimes(2);
  });

  it('leaves no card behind when the user goes back after a failed start', async () => {
    client.startSession.mockRejectedValueOnce(new Error('tmux is not installed'));
    client.deleteEmptyCard.mockResolvedValue(undefined);
    renderPicker();
    await openForm();
    await userEvent.type(name(), 'Abandon');
    await userEvent.click(start());
    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(client.createCard).toHaveBeenCalledOnce();
    expect(client.deleteEmptyCard).toHaveBeenCalledWith(12);
  });

  it('shows the start failure even when the card it made cannot be removed', async () => {
    client.startSession.mockRejectedValueOnce(new Error('tmux is not installed'));
    client.deleteEmptyCard.mockRejectedValue(new Error('Card #12 is not empty'));
    renderPicker();
    await openForm();
    await userEvent.type(name(), 'Kept');
    await userEvent.click(start());
    expect((await screen.findByRole('alert')).textContent).toBe('tmux is not installed');
  });

  it('shows why a folder could not be added', async () => {
    client.addProject.mockRejectedValue(new Error('No such folder: /nowhere'));
    renderPicker();
    await openForm();
    await userEvent.clear(folder());
    await userEvent.type(folder(), '/nowhere');
    await userEvent.type(name(), 'Lost');
    await userEvent.click(start());
    expect((await screen.findByRole('alert')).textContent).toBe('No such folder: /nowhere');
    expect(client.createCard).not.toHaveBeenCalled();
  });

  it('goes back to the list on Escape and on Back without closing', async () => {
    const { onClose } = renderPicker();
    await openForm();
    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input());
    await openForm();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(input()).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
