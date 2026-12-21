import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emulateScreenWidth } from './screen-width.ts';

const reportScreen = vi.hoisted(() => vi.fn());

vi.mock('../src/api/client.ts', () => ({ reportScreen }));

const { useCardReport } = await import('../src/api/use-screen-report.ts');
const { CardPanes } = await import('../src/components/CardPanes.tsx');

function Reporter({ cardId }: { readonly cardId: number | null }) {
  useCardReport(cardId);
  return null;
}

beforeEach(() => {
  reportScreen.mockReset().mockResolvedValue(undefined);
});

describe('reporting the opened screen', () => {
  it('tells once for each card opened, never which card', () => {
    const { rerender } = render(<Reporter cardId={null} />);
    rerender(<Reporter cardId={7} />);
    rerender(<Reporter cardId={7} />);
    rerender(<Reporter cardId={8} />);
    expect(reportScreen.mock.calls).toEqual([['card'], ['card']]);
  });

  it('leaves the board working when the report fails', async () => {
    reportScreen.mockRejectedValue(new Error('offline'));
    render(<Reporter cardId={7} />);
    await act(() => Promise.resolve());
    expect(reportScreen).toHaveBeenCalledOnce();
  });

  it('tells which part of the card a phone switched to', async () => {
    emulateScreenWidth(390);
    render(
      <CardPanes
        cardId={7}
        cardPane={null}
        notesPane={null}
        filesPane={null}
        terminalPane={() => null}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Files' }));
    expect(reportScreen).toHaveBeenCalledExactlyOnceWith('files on phone');
  });
});
