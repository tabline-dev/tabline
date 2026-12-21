import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';

const client = vi.hoisted(() => ({
  listCardFiles: vi.fn(() => Promise.resolve([])),
  downloadSessionFile: vi.fn(),
  listCards: vi.fn(),
  listProjects: vi.fn(),
  listSpaces: vi.fn(),
  listSessions: vi.fn(),
  getMachine: vi.fn(() => Promise.resolve({ userHome: '/home/someone' })),
  getUsage: vi.fn(() => Promise.resolve(null)),
  getAccess: vi.fn(() =>
    Promise.resolve({
      viewer: 'local',
      permissions: {
        access: 'full',
        sees: 'own',
        selectedSessionIds: [],
        canCreateSessions: true,
        allowedFolders: [],
        sessionLimit: null,
      },
    }),
  ),
  getCard: vi.fn(),
  getStatistics: vi.fn(() => Promise.resolve({ available: false, allowed: null })),
  reportScreen: vi.fn(() => Promise.resolve()),
  getTour: vi.fn(() => Promise.resolve({ welcomeDismissed: true, demo: null })),
  saveWelcomeDismissed: vi.fn(),
  startTourDemo: vi.fn(),
  removeTourDemo: vi.fn(),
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
    client.listSpaces.mockResolvedValue([]);
    client.listSessions.mockResolvedValue([]);
    client.getCard.mockResolvedValue({
      card: { id: 1, title: 'Open card', description: '', status: 'in_progress' },
      project: { id: 1, name: 'alpha', path: '/a' },
      lists: [{ id: 1, cardId: 1, name: 'Main', position: 1, working: true }],
      items: [],
      notes: [],
      sessions: [],
      question: null,
      pastQuestions: [],
    });
    localStorage.clear();
    window.history.replaceState(null, '', '/#card/1');
  });

  it('keeps the tab open when Escape is pressed on the tab', async () => {
    render(<Workbench />);
    await screen.findByRole('heading', { level: 2, name: 'Open card' });
    screen.getByRole('tab', { name: 'Open card, idle' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('heading', { level: 2, name: 'Open card' })).toBeDefined();
    expect(window.location.hash).toBe('#card/1');
  });
});
