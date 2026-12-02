import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { summaryOf } from './card-summaries.ts';
import { emulateScreenWidth } from './screen-width.ts';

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
  CardEditor: ({
    cardId,
    focusOnLoad,
    onMissing,
  }: {
    cardId: number;
    focusOnLoad: boolean;
    onMissing: () => void;
  }) => (
    <section aria-label="Card editor" data-focus-on-load={String(focusOnLoad)}>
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
const press = (init: KeyboardEventInit): boolean =>
  fireEvent.keyDown(document.activeElement ?? document.body, init);
const sidebarSeparator = () => screen.getByRole('separator', { name: 'Resize sidebar' });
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

  it('hides the sidebar with Ctrl+B and keeps it hidden after a reload', async () => {
    const { unmount } = render(<Workbench />);
    await within(sidebar()).findByText('Alpha waiting');
    expect(press({ key: 'b', code: 'KeyB', ctrlKey: true })).toBe(false);
    expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
    expect(screen.queryByRole('separator', { name: 'Resize sidebar' })).toBeNull();
    expect(localStorage.getItem('tracker.sidebar')).toBe('hidden');
    unmount();
    render(<Workbench />);
    expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
    press({ key: 'b', code: 'KeyB', ctrlKey: true });
    expect(await within(sidebar()).findByText('Alpha waiting')).toBeDefined();
  });

  it('moves focus out of the sidebar when Ctrl+B hides it', async () => {
    render(<Workbench />);
    (await within(sidebar()).findByRole('button', { name: /Alpha working/ })).focus();
    press({ key: 'b', code: 'KeyB', ctrlKey: true });
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'No card open' }));
  });

  it('leaves keys that are not shortcuts to the browser', () => {
    render(<Workbench />);
    expect(press({ key: 'w', code: 'KeyW' })).toBe(true);
    expect(press({ key: 'c', code: 'KeyC', ctrlKey: true })).toBe(true);
  });

  it('activates tabs by their position with Alt and a digit, handing focus to the editor', async () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [1, 3], active: 3 }));
    render(<Workbench />);
    const cardEditor = () => within(editor()).getByRole('region', { name: 'Card editor' });
    await userEvent.click(
      await within(editor()).findByRole('tab', { name: 'Alpha waiting, needs you' }),
    );
    expect(cardEditor().dataset['focusOnLoad']).toBe('false');
    expect(press({ key: '2', code: 'Digit2', altKey: true })).toBe(false);
    expect(within(editor()).getByText('editing card 3')).toBeDefined();
    expect(cardEditor().dataset['focusOnLoad']).toBe('true');
    press({ key: '1', code: 'Digit1', altKey: true });
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
    press({ key: '5', code: 'Digit5', altKey: true });
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('closes the active tab with Alt+W and focuses the tab that takes its place', async () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [1, 3], active: 3 }));
    render(<Workbench />);
    await within(sidebar()).findByText('Alpha waiting');
    expect(press({ key: 'w', code: 'KeyW', altKey: true })).toBe(false);
    expect(within(editor()).queryByRole('tab', { name: 'Alpha working, working' })).toBeNull();
    expect(document.activeElement).toBe(
      within(editor()).getByRole('tab', { name: 'Alpha waiting, needs you' }),
    );
  });

  it('leaves Alt+W to the page when no tab is open', () => {
    render(<Workbench />);
    expect(press({ key: 'w', code: 'KeyW', altKey: true })).toBe(true);
    expect(screen.getByRole('region', { name: 'No card open' })).toBeDefined();
  });

  it('leaves Alt and a digit to the page when there is no such tab', async () => {
    localStorage.setItem('tracker.tabs', JSON.stringify({ open: [1, 3], active: 3 }));
    render(<Workbench />);
    await within(sidebar()).findByText('Alpha waiting');
    expect(press({ key: '5', code: 'Digit5', altKey: true })).toBe(true);
  });

  it('leaves Alt+N to the page when no card needs you', async () => {
    client.listCards.mockResolvedValue([summaryOf(3, { sessionState: 'working' })]);
    render(<Workbench />);
    await within(sidebar()).findByText('card 3');
    expect(press({ key: 'n', code: 'KeyN', altKey: true })).toBe(true);
  });

  it('writes the sidebar width once a drag ends, not while it moves', async () => {
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', {
      configurable: true,
      value: vi.fn(),
    });
    render(<Workbench />);
    await within(sidebar()).findByText('Alpha waiting');
    fireEvent.pointerDown(sidebarSeparator(), { button: 0, pointerId: 1, clientX: 300 });
    fireEvent.pointerMove(sidebarSeparator(), { pointerId: 1, clientX: 350 });
    expect(sidebarSeparator().getAttribute('aria-valuenow')).toBe('350');
    expect(localStorage.getItem('tracker.sidebarWidth')).toBeNull();
    fireEvent.pointerUp(sidebarSeparator(), { pointerId: 1, clientX: 360 });
    expect(localStorage.getItem('tracker.sidebarWidth')).toBe('360');
  });

  it('opens the cards that need you in turn with Alt+N', async () => {
    render(<Workbench />);
    await within(sidebar()).findByText('Alpha waiting');
    press({ key: 'n', code: 'KeyN', altKey: true });
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
    press({ key: 'n', code: 'KeyN', altKey: true });
    expect(within(editor()).getByText('editing card 2')).toBeDefined();
    press({ key: 'n', code: 'KeyN', altKey: true });
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('resizes the sidebar with its separator and remembers the width', async () => {
    const { container, unmount } = render(<Workbench />);
    await within(sidebar()).findByText('Alpha waiting');
    expect(sidebarSeparator().getAttribute('aria-valuenow')).toBe('300');
    sidebarSeparator().focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(sidebarSeparator().getAttribute('aria-valuenow')).toBe('316');
    expect(localStorage.getItem('tracker.sidebarWidth')).toBe('316');
    const workbench = container.firstElementChild as HTMLElement;
    expect(workbench.style.getPropertyValue('--sidebar-width')).toBe('316px');
    unmount();
    render(<Workbench />);
    expect(sidebarSeparator().getAttribute('aria-valuenow')).toBe('316');
    fireEvent.doubleClick(sidebarSeparator());
    expect(sidebarSeparator().getAttribute('aria-valuenow')).toBe('300');
  });

  it('keeps a stored sidebar width within 180 to 480 pixels', () => {
    localStorage.setItem('tracker.sidebarWidth', '900');
    render(<Workbench />);
    expect(sidebarSeparator().getAttribute('aria-valuenow')).toBe('480');
    expect(sidebarSeparator().getAttribute('aria-valuemin')).toBe('180');
  });

  it('ignores the Alt shortcuts while typing in a text field but still toggles the sidebar', async () => {
    render(<Workbench />);
    await userEvent.click(await screen.findByRole('button', { name: 'New card' }));
    screen.getByRole('textbox', { name: 'New card title' }).focus();
    expect(press({ key: 'n', code: 'KeyN', altKey: true })).toBe(true);
    expect(within(editor()).queryByText('editing card 1')).toBeNull();
    expect(press({ key: 'b', code: 'KeyB', ctrlKey: true })).toBe(false);
    expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
  });

  it('leaves Ctrl+B to the terminal while it has focus but takes Alt+N', async () => {
    render(<Workbench />);
    await within(sidebar()).findByText('Alpha waiting');
    const terminal = document.createElement('div');
    terminal.className = 'xterm';
    const terminalInput = document.createElement('textarea');
    terminal.append(terminalInput);
    document.body.append(terminal);
    try {
      terminalInput.focus();
      expect(press({ key: 'b', code: 'KeyB', ctrlKey: true })).toBe(true);
      expect(sidebar()).toBeDefined();
      expect(press({ key: 'n', code: 'KeyN', altKey: true })).toBe(false);
      expect(within(editor()).getByText('editing card 1')).toBeDefined();
      expect(press({ key: 'Dead', code: 'KeyN', altKey: true })).toBe(true);
      expect(within(editor()).getByText('editing card 1')).toBeDefined();
    } finally {
      terminal.remove();
    }
  });

  describe('on a narrow screen', () => {
    beforeEach(() => {
      emulateScreenWidth(800);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('hides the sidebar until the Cards button shows it over the editor', async () => {
      render(<Workbench />);
      expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
      const toggle = screen.getByRole('button', { name: 'Cards' });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      await userEvent.click(toggle);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(sidebar().id).toBe(toggle.getAttribute('aria-controls'));
      expect(screen.queryByRole('separator', { name: 'Resize sidebar' })).toBeNull();
    });

    it('closes the sidebar overlay once a card is opened from it', async () => {
      render(<Workbench />);
      await userEvent.click(screen.getByRole('button', { name: 'Cards' }));
      await userEvent.click(
        await within(sidebar()).findByRole('button', { name: /Alpha working/ }),
      );
      expect(within(editor()).getByText('editing card 3')).toBeDefined();
      expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
    });

    it('moves focus to the first row when the overlay opens and back to Cards when it closes', async () => {
      render(<Workbench />);
      await screen.findByRole('button', { name: '2 need you' });
      const toggle = screen.getByRole('button', { name: 'Cards' });
      await userEvent.click(toggle);
      expect(document.activeElement).toBe(
        within(sidebar()).getByRole('button', { name: /Alpha waiting/ }),
      );
      await userEvent.click(toggle);
      expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
      expect(document.activeElement).toBe(toggle);
    });

    it('closes the overlay on Escape from a row and returns focus to Cards', async () => {
      render(<Workbench />);
      await screen.findByRole('button', { name: '2 need you' });
      await userEvent.click(screen.getByRole('button', { name: 'Cards' }));
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cards' }));
    });

    it('keeps the overlay open on Escape in its new card title field', async () => {
      render(<Workbench />);
      await userEvent.click(screen.getByRole('button', { name: 'Cards' }));
      await userEvent.click(await within(sidebar()).findByRole('button', { name: 'New card' }));
      await userEvent.keyboard('{Escape}');
      expect(sidebar()).toBeDefined();
    });

    it('closes the overlay on a click on the backdrop', async () => {
      const { container } = render(<Workbench />);
      await userEvent.click(screen.getByRole('button', { name: 'Cards' }));
      const backdrop = container.querySelector('.sidebar-backdrop');
      if (backdrop === null) throw new Error('no backdrop');
      await userEvent.click(backdrop);
      expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
      expect(container.querySelector('.sidebar-backdrop')).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cards' }));
    });

    it('makes the editor inert while the overlay is open', async () => {
      const { container } = render(<Workbench />);
      const main = () => container.querySelector('main');
      expect(main()?.hasAttribute('inert')).toBe(false);
      await userEvent.click(screen.getByRole('button', { name: 'Cards' }));
      expect(main()?.hasAttribute('inert')).toBe(true);
      await userEvent.click(screen.getByRole('button', { name: 'Cards' }));
      expect(main()?.hasAttribute('inert')).toBe(false);
    });

    it('closes the overlay when the window widens and keeps it closed when it narrows again', async () => {
      localStorage.setItem('tracker.sidebar', 'hidden');
      render(<Workbench />);
      await userEvent.click(screen.getByRole('button', { name: 'Cards' }));
      act(() => {
        emulateScreenWidth(1200);
      });
      expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('region', { name: 'No card open' }));
      act(() => {
        emulateScreenWidth(800);
      });
      expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
    });

    it('moves focus to the editor when the window narrows while focus is in the sidebar', async () => {
      emulateScreenWidth(1200);
      render(<Workbench />);
      (await within(sidebar()).findByRole('button', { name: /Alpha working/ })).focus();
      act(() => {
        emulateScreenWidth(800);
      });
      expect(document.activeElement).toBe(screen.getByRole('region', { name: 'No card open' }));
    });

    it('toggles the overlay with Ctrl+B without changing the stored wide-screen choice', () => {
      render(<Workbench />);
      press({ key: 'b', code: 'KeyB', ctrlKey: true });
      expect(sidebar()).toBeDefined();
      press({ key: 'b', code: 'KeyB', ctrlKey: true });
      expect(screen.queryByRole('complementary', { name: 'Cards' })).toBeNull();
      expect(localStorage.getItem('tracker.sidebar')).toBeNull();
    });
  });
});
