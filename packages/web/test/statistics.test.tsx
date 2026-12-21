import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getStatistics: vi.fn(),
  saveStatisticsAllowed: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);
vi.mock('../src/api/events.ts', () => ({ onChange: () => () => undefined }));

const { StatisticsQuestion, StatisticsSetting } = await import('../src/components/Statistics.tsx');

beforeEach(() => {
  client.getStatistics.mockReset().mockResolvedValue({ available: true, allowed: null });
  client.saveStatisticsAllowed.mockReset().mockResolvedValue({ available: true, allowed: true });
});

describe('StatisticsQuestion', () => {
  it('says what is shared and what never is, with refusing in focus', async () => {
    render(<StatisticsQuestion />);
    await screen.findByRole('heading', { name: 'Share anonymous usage statistics?' });
    expect(screen.getByText(/Never your cards, notes, code/)).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Don’t share' }));
  });

  it('shares only after the user chooses to', async () => {
    render(<StatisticsQuestion />);
    await userEvent.click(await screen.findByRole('button', { name: 'Share' }));
    expect(client.saveStatisticsAllowed).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('takes closing the question as a refusal', async () => {
    render(<StatisticsQuestion />);
    await screen.findByRole('button', { name: 'Share' });
    await userEvent.keyboard('{Escape}');
    expect(client.saveStatisticsAllowed).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    { available: false, allowed: null },
    { available: true, allowed: false },
    { available: true, allowed: true },
  ])('asks nothing when the answer is known or there is nothing to share: %o', async (state) => {
    client.getStatistics.mockResolvedValue(state);
    render(<StatisticsQuestion />);
    await vi.waitFor(() => {
      expect(client.getStatistics).toHaveBeenCalled();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('StatisticsSetting', () => {
  it('stops sharing when the box is cleared', async () => {
    client.getStatistics.mockResolvedValue({ available: true, allowed: true });
    render(<StatisticsSetting />);
    await userEvent.click(
      await screen.findByRole('checkbox', { name: 'Share anonymous usage statistics' }),
    );
    expect(client.saveStatisticsAllowed).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('says so when the board has nowhere to send statistics', async () => {
    client.getStatistics.mockResolvedValue({ available: false, allowed: null });
    render(<StatisticsSetting />);
    expect(await screen.findByText('This board sends no usage statistics.')).toBeDefined();
  });
});
