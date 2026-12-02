import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';

const client = vi.hoisted(() => ({
  listCards: vi.fn(),
  listProjects: vi.fn(),
  getCard: vi.fn(),
}));

vi.mock('../src/api/events.ts', () => ({ onChange: () => () => undefined }));
vi.mock('../src/api/client.ts', () => client);
vi.mock('../src/components/TerminalView.tsx', () => ({
  TerminalView: () => <div data-testid="terminal-view" />,
}));

const { Workbench } = await import('../src/components/Workbench.tsx');

describe('Workbench with the card editor', () => {
  beforeEach(() => {
    client.listCards.mockResolvedValue([summaryOf(1, { title: 'Open card' })]);
    client.listProjects.mockResolvedValue([{ id: 1, name: 'alpha', path: '/a' }]);
    client.getCard.mockResolvedValue({
      card: { id: 1, title: 'Open card', description: '', status: 'in_progress' },
      project: { id: 1, name: 'alpha', path: '/a' },
      items: [],
      notes: [],
      sessions: [],
    });
    localStorage.clear();
    window.history.replaceState(null, '', '/#card/1');
  });

  it('keeps the tab open when Escape is pressed on a sidebar row or on the tab', async () => {
    render(<Workbench />);
    await screen.findByRole('heading', { level: 2, name: 'Open card' });
    const sidebar = screen.getByRole('complementary', { name: 'Cards' });
    within(sidebar)
      .getByRole('button', { name: /Open card/ })
      .focus();
    await userEvent.keyboard('{Escape}');
    screen.getByRole('navigation', { name: 'Open cards' }).querySelector('button')?.focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('heading', { level: 2, name: 'Open card' })).toBeDefined();
    expect(window.location.hash).toBe('#card/1');
  });
});
