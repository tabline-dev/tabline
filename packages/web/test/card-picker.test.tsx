import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CardSummary, Project } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';
import { emulateScreenWidth } from './screen-width.ts';

const client = vi.hoisted(() => ({ createCard: vi.fn(), addProject: vi.fn() }));

vi.mock('../src/api/client.ts', () => client);

const { CardPicker } = await import('../src/components/CardPicker.tsx');

const projects: Project[] = [
  { id: 1, name: 'alpha', path: '/a' },
  { id: 2, name: 'beta', path: '/b' },
];

const mixedCards: CardSummary[] = [
  summaryOf(1, {
    title: 'Waiting card',
    sessionState: 'asking',
    lastMessage: 'Earlier reply',
    askingMessage: 'Shall I?',
  }),
  summaryOf(2, {
    title: 'Working card',
    sessionState: 'working',
    projectId: 2,
    projectName: 'beta',
  }),
  summaryOf(3, { title: 'Backlog card', status: 'backlog', doneCount: 2, itemCount: 5 }),
  summaryOf(4, { title: 'Done card', status: 'done' }),
];

interface PickerOptions {
  readonly cards?: readonly CardSummary[] | null;
  readonly projects?: readonly Project[];
  readonly projectId?: number | null;
  readonly notifications?: { readonly enabled: boolean; readonly onToggle: () => void };
}

function renderPicker(options: PickerOptions = {}) {
  const onOpenCard = vi.fn();
  const onProjectChange = vi.fn();
  const onClose = vi.fn();
  render(
    <CardPicker
      cards={options.cards === undefined ? mixedCards : options.cards}
      projects={options.projects ?? projects}
      projectId={options.projectId ?? null}
      onOpenCard={onOpenCard}
      onProjectChange={onProjectChange}
      onClose={onClose}
      {...(options.notifications === undefined ? {} : { notifications: options.notifications })}
    />,
  );
  return { onOpenCard, onProjectChange, onClose };
}

const input = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Find a card' });
const optionNames = () => screen.getAllByRole('option').map((option) => option.textContent);
const activeOption = () => {
  const id = input().getAttribute('aria-activedescendant');
  return id === null ? null : document.getElementById(id);
};

describe('CardPicker', () => {
  beforeEach(() => {
    client.createCard.mockReset();
    client.addProject.mockReset();
  });

  it('opens as a dialog with a focused combobox that controls the list', () => {
    renderPicker();
    expect(screen.getByRole('dialog', { name: 'Open a card' })).toBeDefined();
    expect(document.activeElement).toBe(input());
    const listbox = screen.getByRole('listbox');
    expect(input().getAttribute('aria-controls')).toBe(listbox.id);
    expect(input().getAttribute('aria-expanded')).toBe('true');
  });

  it('lists the cards under their group headings in attention order, then the commands', () => {
    renderPicker();
    const groups = screen
      .getAllByRole('group')
      .map((group) => group.querySelector('legend')?.textContent);
    expect(groups).toEqual(['Needs you', 'Working', 'Backlog', 'Done', 'Commands']);
    expect(optionNames().map((name) => name.split(',')[0])).toEqual([
      'Waiting card',
      'Working card',
      'Backlog card',
      'Done card',
      'Switch project…',
      'Add project…',
    ]);
  });

  it('shows only the cards of the filtered project and then no project names', () => {
    renderPicker({ projectId: 1 });
    expect(screen.queryByRole('option', { name: /Working card/ })).toBeNull();
    const backlog = screen.getByRole('option', { name: /Backlog card/ });
    expect(within(backlog).queryByText('alpha')).toBeNull();
  });

  it('shows the project of each card when all projects are shown', () => {
    renderPicker();
    expect(
      within(screen.getByRole('option', { name: /Working card/ })).getByText('beta'),
    ).toBeDefined();
  });

  it('shows the indicator and state of each card', () => {
    renderPicker();
    const waiting = screen.getByRole('option', { name: /^Waiting card, needs you/ });
    expect(waiting.querySelector('.indicator-asking')).not.toBeNull();
    expect(screen.getByRole('option', { name: /^Working card, working/ })).toBeDefined();
  });

  it('shows the question under a card that needs you, not its earlier reply', () => {
    renderPicker();
    const row = screen.getByRole('option', { name: /Waiting card/ });
    expect(within(row).getByText('Shall I?')).toBeDefined();
    expect(row.textContent).not.toContain('Earlier reply');
  });

  it('shows progress only for a card with steps', () => {
    renderPicker();
    expect(
      within(screen.getByRole('option', { name: /Backlog card/ })).getByText('2/5'),
    ).toBeDefined();
    expect(
      within(screen.getByRole('option', { name: /Working card/ })).queryByText('0/0'),
    ).toBeNull();
  });

  it('lists at most 20 done cards and 50 cards in all', () => {
    const cards = [
      ...Array.from({ length: 40 }, (_, index) => summaryOf(index + 1, { status: 'backlog' })),
      ...Array.from({ length: 30 }, (_, index) => summaryOf(index + 101, { status: 'done' })),
    ];
    renderPicker({ cards });
    const done = screen.getByRole('group', { name: 'Done' });
    expect(within(done).getAllByRole('option')).toHaveLength(10);
    const backlog = screen.getByRole('group', { name: 'Backlog' });
    expect(within(backlog).getAllByRole('option')).toHaveLength(40);
  });

  it('caps done cards at 20 when there is room for more', () => {
    const cards = Array.from({ length: 30 }, (_, index) =>
      summaryOf(index + 1, { status: 'done' }),
    );
    renderPicker({ cards });
    expect(within(screen.getByRole('group', { name: 'Done' })).getAllByRole('option')).toHaveLength(
      20,
    );
  });

  it('says it is loading until the cards arrive', () => {
    renderPicker({ cards: null });
    expect(screen.getByText('Loading…')).toBeDefined();
  });

  it('says there are no cards when the list is empty', () => {
    renderPicker({ cards: [] });
    expect(screen.getByText('No cards')).toBeDefined();
  });

  it('matches the typed query against titles and project names in one flat list', async () => {
    renderPicker();
    await userEvent.type(input(), 'beta');
    expect(screen.queryByRole('group', { name: 'Needs you' })).toBeNull();
    expect(screen.getByRole('option', { name: /Working card/ })).toBeDefined();
    expect(screen.queryByRole('option', { name: /Waiting card/ })).toBeNull();
  });

  it('puts a new card row per project first while all projects are shown', async () => {
    renderPicker();
    await userEvent.type(input(), 'wrk');
    expect(optionNames().slice(0, 3)).toEqual([
      'New card “wrk” in alpha',
      'New card “wrk” in beta',
      expect.stringMatching(/^Working card/),
    ]);
  });

  it('offers the new card only in the filtered project', async () => {
    renderPicker({ projectId: 2 });
    await userEvent.type(input(), 'Fix');
    expect(
      screen.getAllByRole('option', { name: /^New card/ }).map((option) => option.textContent),
    ).toEqual(['New card “Fix” in beta']);
  });

  it('makes a card whose title contains the query the active row, ahead of the new card rows', async () => {
    renderPicker();
    await userEvent.type(input(), 'WORK');
    expect(activeOption()?.textContent).toMatch(/^Working card/);
    expect(activeOption()?.getAttribute('aria-selected')).toBe('true');
  });

  it('makes a card whose project contains the query the active row', async () => {
    renderPicker();
    await userEvent.type(input(), 'bet');
    expect(activeOption()?.textContent).toMatch(/^Working card/);
  });

  it('keeps the new card active when cards match the query only loosely', async () => {
    renderPicker({ projectId: 1 });
    await userEvent.type(input(), 'wtng');
    expect(screen.getByRole('option', { name: /^Waiting card/ })).toBeDefined();
    expect(activeOption()?.textContent).toBe('New card “wtng” in alpha');
  });

  it('makes a command whose name contains the query the active row when no card does', async () => {
    renderPicker({ projectId: 1 });
    await userEvent.type(input(), 'switch');
    expect(activeOption()?.textContent).toBe('Switch project…');
  });

  it('makes the new card the active row when nothing else matches', async () => {
    renderPicker({ projectId: 1 });
    await userEvent.type(input(), 'zzz');
    expect(activeOption()?.textContent).toBe('New card “zzz” in alpha');
  });

  it('opens the active card on Enter', async () => {
    const { onOpenCard } = renderPicker();
    await userEvent.type(input(), '{Enter}');
    expect(onOpenCard).toHaveBeenCalledWith(1);
  });

  it('moves the active row with the arrow keys, wrapping around', async () => {
    const { onOpenCard } = renderPicker();
    await userEvent.type(input(), '{ArrowDown}{ArrowDown}');
    expect(activeOption()?.textContent).toMatch(/^Backlog card/);
    await userEvent.type(input(), '{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(activeOption()?.textContent).toBe('Add project…');
    await userEvent.type(input(), '{ArrowDown}{ArrowDown}{Enter}');
    expect(onOpenCard).toHaveBeenCalledWith(2);
  });

  it('opens a card when its row is clicked', async () => {
    const { onOpenCard } = renderPicker();
    await userEvent.click(screen.getByRole('option', { name: /Working card/ }));
    expect(onOpenCard).toHaveBeenCalledWith(2);
  });

  it('creates the card with the trimmed query in its project and opens it', async () => {
    client.createCard.mockResolvedValue({ card: { id: 42 } });
    const { onOpenCard } = renderPicker({ projectId: 2 });
    await userEvent.type(input(), '  Fix login  {Enter}');
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(42);
    });
    expect(client.createCard).toHaveBeenCalledWith({ projectId: 2, title: 'Fix login' });
  });

  it('shows the error and keeps the query when creating the card fails', async () => {
    client.createCard.mockRejectedValue(new Error('The server answered 500'));
    const { onOpenCard } = renderPicker({ projectId: 1 });
    await userEvent.type(input(), 'Fix login{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
    expect(input().value).toBe('Fix login');
    expect(onOpenCard).not.toHaveBeenCalled();
  });

  it('offers no new card for a query of blanks and keeps the first row active', async () => {
    const { onOpenCard } = renderPicker({ projectId: 1 });
    await userEvent.type(input(), '   ');
    expect(screen.queryByRole('option', { name: /^New card/ })).toBeNull();
    await userEvent.keyboard('{Enter}');
    expect(onOpenCard).toHaveBeenCalledWith(1);
    expect(client.createCard).not.toHaveBeenCalled();
  });

  it('creates one card when Enter is pressed again while the first create is pending', async () => {
    let finish: (view: { card: { id: number } }) => void = () => undefined;
    client.createCard.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { onOpenCard } = renderPicker({ projectId: 1 });
    await userEvent.type(input(), 'Fix login{Enter}');
    const row = screen.getByRole('option', { name: /^New card/ });
    expect(row.getAttribute('aria-disabled')).toBe('true');
    await userEvent.keyboard('{Enter}');
    await userEvent.click(row);
    expect(client.createCard).toHaveBeenCalledOnce();
    finish({ card: { id: 42 } });
    await waitFor(() => {
      expect(onOpenCard).toHaveBeenCalledWith(42);
    });
    expect(onOpenCard).toHaveBeenCalledOnce();
  });

  it('forgets a failed create once another step opens', async () => {
    client.createCard.mockRejectedValue(new Error('The server answered 500'));
    renderPicker({ projectId: 1 });
    await userEvent.type(input(), 'zzz{Enter}');
    await screen.findByRole('alert');
    await userEvent.clear(input());
    await userEvent.click(screen.getByRole('option', { name: 'Switch project…' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lists the commands after the cards and matches them by name', async () => {
    renderPicker({ projectId: 1 });
    await userEvent.type(input(), 'add pro');
    const names = optionNames();
    expect(names).toContain('Add project…');
    expect(names).not.toContain('Switch project…');
    expect(names.at(-1)).toBe('Add project…');
  });

  it('switches the project filter from a second step', async () => {
    const { onProjectChange } = renderPicker({ projectId: 1 });
    await userEvent.click(screen.getByRole('option', { name: 'Switch project…' }));
    expect(screen.getByRole('dialog', { name: 'Switch project' })).toBeDefined();
    expect(optionNames()).toEqual(['All projects', 'alpha, current', 'beta']);
    expect(
      within(screen.getByRole('option', { name: /^alpha/ })).getByText('current'),
    ).toBeDefined();
    const projectField = screen.getByRole('combobox', { name: 'Find a project' });
    expect(projectField.getAttribute('aria-activedescendant')).toBe(
      screen.getByRole('option', { name: /^alpha/ }).id,
    );
    expect(document.activeElement).toBe(projectField);
    await userEvent.keyboard('bet{Enter}');
    expect(onProjectChange).toHaveBeenCalledWith(2);
  });

  it('switches to all projects', async () => {
    const { onProjectChange } = renderPicker({ projectId: 1 });
    await userEvent.click(screen.getByRole('option', { name: 'Switch project…' }));
    await userEvent.click(screen.getByRole('option', { name: 'All projects' }));
    expect(onProjectChange).toHaveBeenCalledWith(null);
  });

  it('adds a project from a path step and switches to it', async () => {
    client.addProject.mockResolvedValue({ id: 9, name: 'gamma', path: '/g' });
    const { onProjectChange } = renderPicker();
    await userEvent.click(screen.getByRole('option', { name: 'Add project…' }));
    const path = screen.getByRole<HTMLInputElement>('textbox', { name: 'Project path' });
    expect(document.activeElement).toBe(path);
    await userEvent.type(path, ' /g {Enter}');
    await waitFor(() => {
      expect(onProjectChange).toHaveBeenCalledWith(9);
    });
    expect(client.addProject).toHaveBeenCalledWith('/g');
  });

  it('shows the error and keeps the path when adding the project fails', async () => {
    client.addProject.mockRejectedValue(new Error('Not a directory'));
    const { onProjectChange } = renderPicker();
    await userEvent.click(screen.getByRole('option', { name: 'Add project…' }));
    const path = screen.getByRole<HTMLInputElement>('textbox', { name: 'Project path' });
    await userEvent.type(path, '/nope{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe('Not a directory');
    expect(path.value).toBe('/nope');
    expect(document.activeElement).toBe(path);
    expect(onProjectChange).not.toHaveBeenCalled();
  });

  it('says a path is needed instead of adding an empty one', async () => {
    renderPicker();
    await userEvent.click(screen.getByRole('option', { name: 'Add project…' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Project path' }), '{Enter}');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Enter the path of a project folder',
    );
    expect(client.addProject).not.toHaveBeenCalled();
  });

  it('offers the notifications command only when it is given, named by its state', async () => {
    const onToggle = vi.fn();
    renderPicker({ notifications: { enabled: false, onToggle } });
    await userEvent.click(screen.getByRole('option', { name: 'Enable notifications' }));
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('names the notifications command Disable while they are on', () => {
    renderPicker({ notifications: { enabled: true, onToggle: vi.fn() } });
    expect(screen.getByRole('option', { name: 'Disable notifications' })).toBeDefined();
  });

  it('has no notifications command without the notifications setting', () => {
    renderPicker();
    expect(screen.queryByRole('option', { name: /notifications/ })).toBeNull();
  });

  it('closes on Escape from the card list and from the path step', async () => {
    const { onClose } = renderPicker();
    await userEvent.type(input(), '{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('option', { name: 'Add project…' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Project path' }), '{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('closes on a click on the backdrop but not on a click inside', async () => {
    const { onClose } = renderPicker({ cards: [] });
    await userEvent.click(screen.getByText('No cards'));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes when the browser cancels the dialog', () => {
    const { onClose } = renderPicker();
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('returns focus to the element that had it when it closes', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    try {
      opener.focus();
      const { unmount } = render(
        <CardPicker
          cards={mixedCards}
          projects={projects}
          projectId={null}
          onOpenCard={vi.fn()}
          onProjectChange={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      expect(document.activeElement).toBe(input());
      unmount();
      expect(document.activeElement).toBe(opener);
    } finally {
      opener.remove();
    }
  });
});

describe('CardPicker on a phone', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('closes from the Close button of its full-screen sheet', async () => {
    emulateScreenWidth(390);
    const { onClose } = renderPicker();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('has a Close button on a mid-width screen too', async () => {
    emulateScreenWidth(768);
    const { onClose } = renderPicker();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('has no Close button on a wide screen, where Escape and the backdrop close it', () => {
    emulateScreenWidth(1200);
    renderPicker();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });
});
