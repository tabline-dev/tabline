import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardEvent, CardHistoryPage, CardView } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getCardHistory = vi.fn<(cardId: number, olderThan?: number) => Promise<CardHistoryPage>>();
vi.mock('../src/api/client.ts', () => ({ getCardHistory }));
const { CardHistory } = await import('../src/components/CardHistory.tsx');

function event(id: number, text: string, by = 'device:3'): CardEvent {
  return {
    id,
    at: '2026-12-15T10:00:00.000Z',
    by,
    action: 'deleted',
    subject: 'step',
    text,
    place: String(id),
    list: null,
    before: null,
  };
}

function page(events: readonly CardEvent[], hasOlder = false): CardHistoryPage {
  return { events, hasOlder, deviceNames: { 'device:3': "Anna's Pixel" } };
}

function cardView(): CardView {
  return {
    card: {
      id: 1,
      projectId: 1,
      title: 'Fix login',
      description: '',
      status: 'in_progress',
      createdBy: 'user',
      createdAt: '2026-12-15T09:00:00.000Z',
      updatedAt: '2026-12-15T09:00:00.000Z',
      autoSend: false,
      pauseAtPercent: null,
    },
    project: { id: 1, name: 'app', path: '/work/app' },
    lists: [],
    items: [],
    notes: [],
    sessions: [],
    question: null,
    pastQuestions: [],
  };
}

const rows = () => screen.getAllByRole('listitem').map((row) => row.textContent);

describe('CardHistory', () => {
  beforeEach(() => {
    getCardHistory.mockReset();
  });

  it('asks for the history only once it is opened and names the device', async () => {
    getCardHistory.mockResolvedValue(page([event(2, 'Patch')]));
    render(<CardHistory view={cardView()} viewer="user" />);
    expect(getCardHistory).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText('History'));
    await waitFor(() => {
      expect(rows()[0]).toContain("Anna's Pixel deleted step 2");
    });
    expect(rows()[0]).toContain('Patch');
  });

  it('adds older events and keeps them when the card changes', async () => {
    getCardHistory.mockResolvedValueOnce(page([event(5, 'Five'), event(4, 'Four')], true));
    const { rerender } = render(<CardHistory view={cardView()} viewer="user" />);
    await userEvent.click(screen.getByText('History'));
    getCardHistory.mockResolvedValueOnce(page([event(3, 'Three', 'user')]));
    await userEvent.click(await screen.findByRole('button', { name: 'Show older' }));
    expect(getCardHistory).toHaveBeenLastCalledWith(1, 4);
    await waitFor(() => {
      expect(rows()).toHaveLength(3);
    });
    expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
    getCardHistory.mockResolvedValueOnce(page([event(6, 'Six'), event(5, 'Five')], true));
    rerender(<CardHistory view={cardView()} viewer="user" />);
    await waitFor(() => {
      expect(rows()).toHaveLength(4);
    });
    expect(rows()[3]).toContain('You deleted step 3');
  });
});
