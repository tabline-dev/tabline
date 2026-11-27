import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/api/events.ts', () => ({ onChange: () => () => undefined }));
vi.mock('../src/api/client.ts', () => ({
  listCards: () => Promise.resolve([]),
}));

const { Board } = await import('../src/components/Board.tsx');

describe('Board', () => {
  it('names each column heading with its card count', async () => {
    render(<Board projectId={null} onOpen={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Backlog, 0 cards' })).toBeDefined();
  });
});
