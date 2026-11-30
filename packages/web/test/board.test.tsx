import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardStatus, CardSummary } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listCards } = vi.hoisted(() => ({ listCards: vi.fn() }));

vi.mock('../src/api/events.ts', () => ({ onChange: () => () => undefined }));
vi.mock('../src/api/client.ts', () => ({ listCards }));

const { Board } = await import('../src/components/Board.tsx');

function summaryOf(id: number, title: string, status: CardStatus): CardSummary {
  return {
    card: {
      id,
      projectId: 1,
      title,
      description: '',
      status,
      createdBy: 'user',
      createdAt: '2026-11-27T12:00:00.000Z',
      updatedAt: '2026-11-27T12:00:00.000Z',
    },
    projectName: 'app',
    doneCount: 0,
    itemCount: 0,
    latestSession: null,
  };
}

const column = (name: string) => screen.getByRole('region', { name });

describe('Board', () => {
  beforeEach(() => {
    listCards.mockReset();
  });

  it('names each column heading with its card count', async () => {
    listCards.mockResolvedValue([]);
    render(<Board projectId={null} onOpen={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Backlog, 0 cards' })).toBeDefined();
  });

  it('puts each card in the column of its status and counts them', async () => {
    listCards.mockResolvedValue([
      summaryOf(1, 'First', 'backlog'),
      summaryOf(2, 'Second', 'backlog'),
      summaryOf(3, 'Third', 'in_progress'),
      summaryOf(4, 'Fourth', 'done'),
    ]);
    render(<Board projectId={null} onOpen={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Backlog, 2 cards' });
    expect(screen.getByRole('heading', { name: 'In progress, 1 card' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Done, 1 card' })).toBeDefined();
    expect(within(column('Backlog')).getByText('First')).toBeDefined();
    expect(within(column('Backlog')).getByText('Second')).toBeDefined();
    expect(within(column('In progress')).getByText('Third')).toBeDefined();
    expect(within(column('Done')).getByText('Fourth')).toBeDefined();
    expect(within(column('Done')).queryByText('Third')).toBeNull();
  });

  it('asks for the cards of the chosen project', async () => {
    listCards.mockResolvedValue([]);
    render(<Board projectId={5} onOpen={vi.fn()} />);
    await screen.findByRole('heading', { name: 'Backlog, 0 cards' });
    expect(listCards).toHaveBeenCalledWith(5);
  });

  it('opens a card when its tile is clicked', async () => {
    listCards.mockResolvedValue([summaryOf(3, 'Third', 'in_progress')]);
    const onOpen = vi.fn();
    render(<Board projectId={null} onOpen={onOpen} />);
    await userEvent.click(await screen.findByRole('button', { name: /Third/ }));
    expect(onOpen).toHaveBeenCalledWith(3);
  });

  it('shows the failure instead of the columns when the cards cannot be loaded', async () => {
    listCards.mockRejectedValue(new Error('The server answered 500'));
    render(<Board projectId={null} onOpen={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
    expect(screen.queryByRole('region', { name: 'Backlog' })).toBeNull();
  });
});
