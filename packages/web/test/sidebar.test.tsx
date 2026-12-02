import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardSummary, Project } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';

const { createCard } = vi.hoisted(() => ({ createCard: vi.fn() }));

vi.mock('../src/api/client.ts', () => ({ createCard }));

const { Sidebar } = await import('../src/components/Sidebar.tsx');
const { SidebarNewCard } = await import('../src/components/SidebarNewCard.tsx');

const projects: Project[] = [
  { id: 1, name: 'alpha', path: '/a' },
  { id: 2, name: 'beta', path: '/b' },
  { id: 3, name: 'gamma', path: '/c' },
];

const mixedCards: CardSummary[] = [
  summaryOf(1, { title: 'Waiting card', sessionState: 'waiting_for_you', lastMessage: 'Shall I?' }),
  summaryOf(2, { title: 'Working card', sessionState: 'working', projectName: 'beta' }),
  summaryOf(3, { title: 'Backlog card', status: 'backlog' }),
  summaryOf(4, { title: 'Done card', status: 'done' }),
];

function renderSidebar(
  overrides: Partial<{
    cards: readonly CardSummary[];
    activeCardId: number | null;
    showProjectNames: boolean;
    onOpen: (cardId: number) => void;
  }> = {},
) {
  return render(
    <Sidebar
      id="sidebar"
      hidden={false}
      cards={overrides.cards ?? mixedCards}
      activeCardId={overrides.activeCardId ?? null}
      showProjectNames={overrides.showProjectNames ?? true}
      onOpen={overrides.onOpen ?? vi.fn()}
      projects={projects}
      preferredProjectId={null}
      onCreated={vi.fn()}
    />,
  );
}

const groupHeader = (title: string) =>
  screen.getByRole('button', { name: new RegExp(`^${title}, `) });
const row = (cardId: number) => {
  const element = document.querySelector<HTMLElement>(`[data-card-id="${String(cardId)}"]`);
  if (element === null) throw new Error(`no row for card ${String(cardId)}`);
  return element;
};

describe('Sidebar', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows the non-empty groups in attention order with their counts', () => {
    renderSidebar();
    const headers = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.querySelector('button')?.getAttribute('aria-label'));
    expect(headers).toEqual([
      'Needs you, 1 card',
      'Working, 1 card',
      'Backlog, 1 card',
      'Done, 1 card',
    ]);
    expect(screen.queryByRole('button', { name: /^Idle, / })).toBeNull();
  });

  it('starts with Done collapsed and the other groups expanded', () => {
    renderSidebar();
    expect(groupHeader('Done').getAttribute('aria-expanded')).toBe('false');
    expect(groupHeader('Needs you').getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByText('Done card')).toBeNull();
    expect(screen.getByText('Waiting card')).toBeDefined();
  });

  it('collapses and expands a group when its header is clicked', async () => {
    renderSidebar();
    await userEvent.click(groupHeader('Working'));
    expect(groupHeader('Working').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Working card')).toBeNull();
    await userEvent.click(groupHeader('Done'));
    expect(screen.getByText('Done card')).toBeDefined();
  });

  it('remembers the collapsed groups across reloads', async () => {
    const { unmount } = renderSidebar();
    await userEvent.click(groupHeader('Working'));
    await userEvent.click(groupHeader('Done'));
    expect(JSON.parse(localStorage.getItem('tracker.collapsed') ?? 'null')).toEqual(['working']);
    unmount();
    renderSidebar();
    expect(groupHeader('Working').getAttribute('aria-expanded')).toBe('false');
    expect(groupHeader('Done').getAttribute('aria-expanded')).toBe('true');
  });

  it('falls back to Done collapsed when the stored value is unreadable', () => {
    localStorage.setItem('tracker.collapsed', '{not json');
    renderSidebar();
    expect(groupHeader('Done').getAttribute('aria-expanded')).toBe('false');
  });

  it('opens a card when its row is clicked', async () => {
    const onOpen = vi.fn();
    renderSidebar({ onOpen });
    await userEvent.click(screen.getByRole('button', { name: /Working card/ }));
    expect(onOpen).toHaveBeenCalledWith(2);
  });

  it('marks the row of the active tab as current', () => {
    renderSidebar({ activeCardId: 2 });
    expect(row(2).getAttribute('aria-current')).toBe('true');
    expect(row(1).hasAttribute('aria-current')).toBe(false);
  });

  it('shows the session indicator of each group', () => {
    renderSidebar();
    expect(row(1).querySelector('.indicator-breathing')).not.toBeNull();
    expect(row(2).querySelector('.indicator-spinner')).not.toBeNull();
    expect(row(3).querySelector('.indicator-still')).not.toBeNull();
  });

  it('names the state of each row after its title', () => {
    renderSidebar();
    expect(screen.getByRole('button', { name: /^Waiting card, needs you/ })).toBe(row(1));
    expect(screen.getByRole('button', { name: /^Working card, working/ })).toBe(row(2));
    expect(screen.getByRole('button', { name: /^Backlog card, backlog/ })).toBe(row(3));
  });

  it('shows the last message under a card that needs you', () => {
    renderSidebar();
    expect(within(row(1)).getByText('Shall I?')).toBeDefined();
    expect(within(row(1)).queryByText('alpha')).toBeNull();
  });

  it('shows the project name under other cards only when all projects are shown', () => {
    const { unmount } = renderSidebar();
    expect(within(row(2)).getByText('beta')).toBeDefined();
    unmount();
    renderSidebar({ showProjectNames: false });
    expect(within(row(2)).queryByText('beta')).toBeNull();
  });

  it('shows progress only for a card with steps', () => {
    renderSidebar({
      cards: [
        summaryOf(1, { title: 'Planned', doneCount: 2, itemCount: 5 }),
        summaryOf(2, { title: 'Unplanned' }),
      ],
    });
    expect(within(row(1)).getByText('2/5')).toBeDefined();
    expect(within(row(2)).queryByText('0/0')).toBeNull();
  });

  it('says there are no cards when the list is empty', () => {
    renderSidebar({ cards: [] });
    expect(screen.getByText('No cards')).toBeDefined();
  });
});

const newCardButton = () => screen.getByRole('button', { name: 'New card' });
const titleField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'New card title' });
const projectSelect = () => screen.getByRole<HTMLSelectElement>('combobox', { name: /Project/ });

describe('SidebarNewCard', () => {
  beforeEach(() => {
    createCard.mockReset();
  });

  it('expands into a focused title field and collapses on Escape', async () => {
    render(<SidebarNewCard projects={projects} preferredProjectId={null} onCreated={vi.fn()} />);
    await userEvent.click(newCardButton());
    expect(document.activeElement).toBe(titleField());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('textbox', { name: 'New card title' })).toBeNull();
    expect(document.activeElement).toBe(newCardButton());
  });

  it('creates the card in the chosen project on Enter, collapses and reports the new card', async () => {
    createCard.mockResolvedValue({ card: { id: 42 } });
    const onCreated = vi.fn();
    render(<SidebarNewCard projects={projects} preferredProjectId={null} onCreated={onCreated} />);
    await userEvent.click(newCardButton());
    await userEvent.selectOptions(projectSelect(), '2');
    await userEvent.type(titleField(), '  Fix login  {Enter}');
    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(42);
    });
    expect(createCard).toHaveBeenCalledWith({ projectId: 2, title: 'Fix login' });
    expect(screen.queryByRole('textbox', { name: 'New card title' })).toBeNull();
  });

  it('shows the error and keeps the title when creating the card fails', async () => {
    createCard.mockRejectedValue(new Error('The server answered 500'));
    const onCreated = vi.fn();
    render(<SidebarNewCard projects={projects} preferredProjectId={null} onCreated={onCreated} />);
    await userEvent.click(newCardButton());
    await userEvent.type(titleField(), 'Fix login{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
    expect(titleField().value).toBe('Fix login');
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('says a title is needed instead of ignoring an empty submit', async () => {
    render(<SidebarNewCard projects={projects} preferredProjectId={null} onCreated={vi.fn()} />);
    await userEvent.click(newCardButton());
    fireEvent.submit(titleField());
    expect((await screen.findByRole('alert')).textContent).toBe('Enter a title for the card');
    expect(createCard).not.toHaveBeenCalled();
    await userEvent.type(titleField(), 'x');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks for a project instead of offering the form when there are none', () => {
    render(<SidebarNewCard projects={[]} preferredProjectId={null} onCreated={vi.fn()} />);
    expect(screen.getByText(/Add a project or start/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'New card' })).toBeNull();
  });

  it('offers the project of the current filter first, else the first project', async () => {
    const { rerender } = render(
      <SidebarNewCard projects={projects} preferredProjectId={3} onCreated={vi.fn()} />,
    );
    await userEvent.click(newCardButton());
    expect(projectSelect().value).toBe('3');
    rerender(<SidebarNewCard projects={projects} preferredProjectId={null} onCreated={vi.fn()} />);
    expect(projectSelect().value).toBe('1');
  });

  it('forgets the chosen project on every filter change and keeps it while the filter stays', async () => {
    const { rerender } = render(
      <SidebarNewCard projects={projects} preferredProjectId={2} onCreated={vi.fn()} />,
    );
    await userEvent.click(newCardButton());
    await userEvent.selectOptions(projectSelect(), '3');
    rerender(<SidebarNewCard projects={projects} preferredProjectId={2} onCreated={vi.fn()} />);
    expect(projectSelect().value).toBe('3');
    rerender(<SidebarNewCard projects={projects} preferredProjectId={null} onCreated={vi.fn()} />);
    expect(projectSelect().value).toBe('1');
    await userEvent.selectOptions(projectSelect(), '3');
    rerender(<SidebarNewCard projects={projects} preferredProjectId={2} onCreated={vi.fn()} />);
    rerender(<SidebarNewCard projects={projects} preferredProjectId={null} onCreated={vi.fn()} />);
    expect(projectSelect().value).toBe('1');
  });
});
