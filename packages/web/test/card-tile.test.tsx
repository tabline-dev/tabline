import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardSummary } from '@tracker/core/types';
import { describe, expect, it, vi } from 'vitest';
import { CardTile } from '../src/components/CardTile.tsx';

const summary: CardSummary = {
  card: {
    id: 7,
    projectId: 1,
    title: 'Fix login',
    description: '',
    status: 'in_progress',
    createdBy: 'agent',
    createdAt: '2026-11-27T12:00:00.000Z',
    updatedAt: '2026-11-27T12:20:00.000Z',
  },
  projectName: 'app',
  doneCount: 2,
  itemCount: 5,
  latestSession: {
    id: 's1',
    projectId: 1,
    cardId: 7,
    tmuxTarget: '%1',
    tmuxSocket: '/tmp/tmux-1000/default',
    tmuxServerPid: null,
    state: 'waiting_for_you',
    startedAt: '2026-11-27T12:00:00.000Z',
    lastActivityAt: '2026-11-27T12:21:00.000Z',
    lastMessage: 'Patched the cookie path, tests pass.',
  },
};

describe('CardTile', () => {
  it('shows the title, project, progress, session and last message', () => {
    render(<CardTile summary={summary} onOpen={() => undefined} />);
    for (const text of [
      'Fix login',
      'app',
      '2/5',
      'Waiting for you',
      'Patched the cookie path, tests pass.',
    ]) {
      expect(screen.getByText(text)).toBeDefined();
    }
  });

  it('opens the card when clicked', async () => {
    const onOpen = vi.fn();
    render(<CardTile summary={summary} onOpen={onOpen} />);
    await userEvent.click(screen.getByRole('button'));
    expect(onOpen).toHaveBeenCalledWith(7);
  });

  it('shows no progress for a card without a plan', () => {
    render(
      <CardTile summary={{ ...summary, doneCount: 0, itemCount: 0 }} onOpen={() => undefined} />,
    );
    expect(screen.queryByText('0/0')).toBeNull();
  });
});
