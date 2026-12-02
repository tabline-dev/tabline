import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';

const client = vi.hoisted(() => ({
  listCards: vi.fn(),
  listProjects: vi.fn(),
  addProject: vi.fn(),
  createCard: vi.fn(),
}));
const { changeListeners } = vi.hoisted(() => ({ changeListeners: new Set<() => void>() }));

vi.mock('../src/api/events.ts', () => ({
  onChange: (listener: () => void) => {
    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
    };
  },
}));
vi.mock('../src/api/client.ts', () => client);
vi.mock('../src/components/CardEditor.tsx', () => ({
  CardEditor: ({ cardId, onMissing }: { cardId: number; onMissing: () => void }) => (
    <section aria-label="Card editor">
      {`editing card ${String(cardId)}`}
      <button type="button" onClick={onMissing}>
        Report missing
      </button>
    </section>
  ),
}));

const { Workbench } = await import('../src/components/Workbench.tsx');

const projects = [
  { id: 1, name: 'alpha', path: '/a' },
  { id: 2, name: 'beta', path: '/b' },
];

const cards = [
  summaryOf(1, {
    title: 'Alpha waiting',
    sessionState: 'waiting_for_you',
    lastActivityAt: '2026-12-01T11:00:00.000Z',
  }),
  summaryOf(2, {
    title: 'Beta waiting',
    sessionState: 'waiting_for_you',
    projectId: 2,
    projectName: 'beta',
  }),
  summaryOf(3, { title: 'Alpha working', sessionState: 'working' }),
];

const sidebar = () => screen.getByRole('complementary', { name: 'Cards' });
const editor = () => screen.getByRole('main');
const refreshEverything = () => {
  act(() => {
    for (const listener of changeListeners) listener();
  });
};

describe('Workbench', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    client.listCards.mockResolvedValue(cards);
    client.listProjects.mockResolvedValue(projects);
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    document.title = 'tracker';
  });

  it('loads the cards of all projects once and lists them in the sidebar', async () => {
    render(<Workbench />);
    expect(await within(sidebar()).findByText('Alpha waiting')).toBeDefined();
    expect(within(sidebar()).getByText('Beta waiting')).toBeDefined();
    expect(client.listCards).toHaveBeenCalledWith(null);
  });

  it('filters the sidebar by the chosen project and remembers the choice', async () => {
    const { unmount } = render(<Workbench />);
    await within(sidebar()).findByText('Beta waiting');
    await userEvent.click(screen.getByRole('button', { name: 'Project filter: All projects' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'alpha' }));
    expect(within(sidebar()).queryByText('Beta waiting')).toBeNull();
    expect(within(sidebar()).getByText('Alpha waiting')).toBeDefined();
    expect(localStorage.getItem('tracker.project')).toBe('1');
    unmount();
    render(<Workbench />);
    expect(await screen.findByRole('button', { name: 'Project filter: alpha' })).toBeDefined();
    expect(within(sidebar()).queryByText('Beta waiting')).toBeNull();
  });

  it('counts sessions that need you across all projects in the page title and status bar', async () => {
    localStorage.setItem('tracker.project', '1');
    render(<Workbench />);
    await waitFor(() => {
      expect(document.title).toBe('(2) tracker');
    });
    expect(screen.getByRole('button', { name: '2 need you' })).toBeDefined();
    expect(screen.getByText('1 working')).toBeDefined();
  });

  it('opens a card from the sidebar in a tab and closes the tab again', async () => {
    render(<Workbench />);
    await userEvent.click(await within(sidebar()).findByRole('button', { name: /Alpha working/ }));
    expect(within(editor()).getByText('editing card 3')).toBeDefined();
    expect(within(editor()).getByRole('tab', { name: 'Alpha working, working' })).toBeDefined();
    expect(window.location.hash).toBe('#card/3');
    await userEvent.click(within(editor()).getByRole('button', { name: 'Close Alpha working' }));
    expect(within(editor()).queryByText('editing card 3')).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('closes the tab of a card the server no longer has', async () => {
    window.history.replaceState(null, '', '/#card/3');
    render(<Workbench />);
    await userEvent.click(within(editor()).getByRole('button', { name: 'Report missing' }));
    expect(within(editor()).queryByText('editing card 3')).toBeNull();
    expect(within(editor()).queryByRole('tab')).toBeNull();
  });

  it('titles a tab by its card number when the card is missing from the list', async () => {
    window.history.replaceState(null, '', '/#card/9');
    render(<Workbench />);
    await within(sidebar()).findByText('Alpha waiting');
    expect(within(editor()).getByRole('tab', { name: '#9' }).textContent).toContain('#9');
  });

  it('shows no card number as a tab title while the list loads', () => {
    client.listCards.mockReturnValue(new Promise(() => undefined));
    window.history.replaceState(null, '', '/#card/3');
    render(<Workbench />);
    expect(within(editor()).getByRole('tab', { name: '#3' }).textContent).toContain('…');
  });

  it('names the page with a level one heading', () => {
    render(<Workbench />);
    expect(screen.getByRole('heading', { level: 1, name: 'tracker' })).toBeDefined();
  });

  it('switches the editor between open tabs', async () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [1, 3], active: 3 }));
    render(<Workbench />);
    await userEvent.click(
      await within(editor()).findByRole('tab', { name: 'Alpha waiting, needs you' }),
    );
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('shows the shortcuts and opens the first card that needs you from the empty editor', async () => {
    render(<Workbench />);
    expect(within(editor()).getByText('Command palette')).toBeDefined();
    await userEvent.click(
      await within(editor()).findByRole('button', { name: 'Open next that needs you' }),
    );
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('offers no next card from the empty editor when nothing needs you', async () => {
    client.listCards.mockResolvedValue([summaryOf(3, { sessionState: 'working' })]);
    render(<Workbench />);
    await within(sidebar()).findByText('card 3');
    expect(within(editor()).queryByRole('button', { name: 'Open next that needs you' })).toBeNull();
  });

  it('opens a card created from the sidebar in a tab', async () => {
    client.createCard.mockResolvedValue({ card: { id: 7 } });
    render(<Workbench />);
    await userEvent.click(await screen.findByRole('button', { name: 'New card' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'New card title' }), 'Fresh{Enter}');
    expect(await within(editor()).findByText('editing card 7')).toBeDefined();
  });

  it('offers the filtered project first for a new card', async () => {
    localStorage.setItem('tracker.project', '2');
    render(<Workbench />);
    await userEvent.click(await screen.findByRole('button', { name: 'New card' }));
    expect(
      screen.getByRole<HTMLSelectElement>('combobox', { name: 'Project of the new card' }).value,
    ).toBe('2');
  });

  it('shows the failure when the projects cannot be loaded', async () => {
    client.listProjects.mockRejectedValue(new Error('The server answered 500'));
    render(<Workbench />);
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
    expect(screen.queryByText(/Add a project or start/)).toBeNull();
  });

  it('shows the hint to add a project once the load succeeded with none', async () => {
    client.listProjects.mockResolvedValue([]);
    render(<Workbench />);
    expect(await screen.findByText(/Add a project or start/)).toBeDefined();
  });

  it('keeps the cards and the new card button when a later refresh fails', async () => {
    render(<Workbench />);
    await screen.findByRole('button', { name: 'New card' });
    await within(sidebar()).findByText('Alpha waiting');
    client.listProjects.mockRejectedValue(new Error('The server answered 500'));
    client.listCards.mockRejectedValue(new Error('The server answered 500'));
    refreshEverything();
    expect((await screen.findAllByText('The server answered 500')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'New card' })).toBeDefined();
    expect(within(sidebar()).getByText('Alpha waiting')).toBeDefined();
  });

  it('says it is loading until the cards arrive', async () => {
    client.listCards.mockReturnValue(new Promise(() => undefined));
    render(<Workbench />);
    expect(await screen.findByRole('status')).toBeDefined();
    expect(within(sidebar()).getByText('Loading…')).toBeDefined();
    expect(within(sidebar()).queryByText('No cards')).toBeNull();
  });

  it('shows all projects when the remembered project no longer exists', async () => {
    localStorage.setItem('tracker.project', '9');
    render(<Workbench />);
    expect(
      await screen.findByRole('button', { name: 'Project filter: All projects' }),
    ).toBeDefined();
    expect(await within(sidebar()).findByText('Beta waiting')).toBeDefined();
  });

  it('opens the first card that needs you from the status bar', async () => {
    render(<Workbench />);
    await userEvent.click(await screen.findByRole('button', { name: '2 need you' }));
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('moves focus to the newly active tab after closing a tab with its ×', async () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [1, 3], active: 3 }));
    render(<Workbench />);
    await userEvent.click(
      await within(editor()).findByRole('button', { name: 'Close Alpha working' }),
    );
    expect(document.activeElement).toBe(
      within(editor()).getByRole('tab', { name: 'Alpha waiting, needs you' }),
    );
  });

  it('moves focus to the empty editor after closing the last tab with its ×', async () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [3], active: 3 }));
    render(<Workbench />);
    await userEvent.click(
      await within(editor()).findByRole('button', { name: 'Close Alpha working' }),
    );
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'No card open' }));
  });
});
