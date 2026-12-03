import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionSummary } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionSummaryOf } from './session-summaries.ts';

const client = vi.hoisted(() => ({ createCardForSession: vi.fn() }));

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
}

function renderPicker(options: PickerOptions = {}) {
  const onOpenCard = vi.fn();
  const onClose = vi.fn();
  render(
    <SessionPicker
      sessions={options.sessions === undefined ? sessions : options.sessions}
      openCardIds={options.openCardIds ?? [1]}
      highlightedSessionId={options.highlightedSessionId ?? null}
      failure={options.failure ?? null}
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
    client.createCardForSession.mockReset();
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
