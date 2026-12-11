import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AccessView, UsageSnapshot } from '@tracker/core/types';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clockTime } from '../src/time.ts';
import { phonePaneOf, withEntryPane, withPhonePane } from '../src/workbench/pane-layout.ts';
import { phonePanesSetting } from '../src/workbench/settings.ts';
import { summaryOf } from './card-summaries.ts';
import { emulateScreenWidth } from './screen-width.ts';
import { sessionSummaryOf } from './session-summaries.ts';

const fullAccessView: AccessView = {
  viewer: 'local',
  permissions: {
    access: 'full',
    sees: 'own',
    selectedSessionIds: [],
    canCreateSessions: true,
    allowedFolders: [],
    sessionLimit: null,
  },
};

const client = vi.hoisted(() => ({
  listCardFiles: vi.fn(() => Promise.resolve([])),
  downloadSessionFile: vi.fn(),
  listCards: vi.fn(),
  listProjects: vi.fn(),
  listSpaces: vi.fn(),
  addProject: vi.fn(),
  createCard: vi.fn(),
  listSessions: vi.fn(),
  getMachine: vi.fn(() => Promise.resolve({ userHome: '/home/someone' })),
  getUsage: vi.fn((): Promise<UsageSnapshot | null> => Promise.resolve(null)),
  getAccess: vi.fn((): Promise<AccessView> => new Promise(() => undefined)),
  createCardForSession: vi.fn(),
  pauseSession: vi.fn(),
  updateCard: vi.fn(),
  endSession: vi.fn(),
  getTelegramStatus: vi.fn(),
  getSessionTelegram: vi.fn(() => new Promise(() => undefined)),
  getSessionProxy: vi.fn(() => new Promise(() => undefined)),
  getSessionLaunchProfile: vi.fn(() => new Promise(() => undefined)),
  getLaunchProfiles: vi.fn(() => Promise.resolve({ profiles: [] })),
  getRemoteStatus: vi.fn(() =>
    Promise.resolve({
      configured: false,
      enabled: false,
      relayUrl: null,
      tunnel: 'off',
      lastError: null,
    }),
  ),
  setRemoteEnabled: vi.fn(),
  getRelayServer: vi.fn(() => new Promise(() => undefined)),
  listSshKeys: vi.fn(() => new Promise(() => undefined)),
  listDevices: vi.fn(() => new Promise(() => undefined)),
  getTour: vi.fn(),
  saveWelcomeDismissed: vi.fn(),
  startTourDemo: vi.fn(),
  removeTourDemo: vi.fn(),
}));
const systemTheme = vi.hoisted(() => ({
  startLoadingSystemTerminalTheme: vi.fn(),
  useSystemTerminalTheme: () => ({ status: 'loading' }),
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
vi.mock('../src/workbench/use-system-terminal-theme.ts', () => systemTheme);
vi.mock('../src/components/CardEditor.tsx', () => ({
  CardEditor: ({
    cardId,
    focusOnLoad,
    onMissing,
    onOpenSessions,
    pendingPhoneHeader,
    focusSwitchOnLoad,
  }: {
    cardId: number;
    focusOnLoad: boolean;
    onMissing: () => void;
    onOpenSessions: () => void;
    pendingPhoneHeader: ReactNode;
    focusSwitchOnLoad: boolean;
  }) => (
    <section
      aria-label="Card editor"
      data-focus-on-load={String(focusOnLoad)}
      data-focus-switch-on-load={String(focusSwitchOnLoad)}
    >
      <div data-testid="pending-header">{pendingPhoneHeader}</div>
      {`editing card ${String(cardId)}`}
      <button type="button" onClick={onMissing}>
        Report missing
      </button>
      <button type="button" onClick={onOpenSessions}>
        Switch session
      </button>
    </section>
  ),
}));

const { Workbench } = await import('../src/components/Workbench.tsx');
const { announceLaunchNotice } = await import('../src/launch-notices.ts');

const projects = [
  { id: 1, name: 'alpha', path: '/a' },
  { id: 2, name: 'beta', path: '/b' },
];

const spaces = [
  { id: 1, name: 'Work', folders: ['/a'], createdAt: '2026-12-01T10:00:00.000Z' },
  { id: 2, name: 'Home', folders: ['/b'], createdAt: '2026-12-01T10:00:00.000Z' },
];

const cards = [
  summaryOf(1, {
    title: 'Alpha asking',
    sessionState: 'asking',
    lastActivityAt: '2026-12-01T11:00:00.000Z',
  }),
  summaryOf(2, {
    title: 'Beta asking',
    sessionState: 'asking',
    projectId: 2,
    projectName: 'beta',
  }),
  summaryOf(3, { title: 'Alpha working', sessionState: 'working' }),
];

const editor = () => screen.getByRole('main');
const press = (init: KeyboardEventInit): boolean =>
  fireEvent.keyDown(document.activeElement ?? document.body, init);
const refreshEverything = () => {
  act(() => {
    for (const listener of changeListeners) listener();
  });
};
const startWithTabs = (open: readonly number[], active: number | null) => {
  localStorage.setItem('tracker.tabs', JSON.stringify({ open, active }));
};
const tabNames = () =>
  within(editor())
    .queryAllByRole('tab')
    .map((tab) => tab.textContent);
const cardEditor = () => within(editor()).getByRole('region', { name: 'Card editor' });
const picker = () => screen.getByRole('dialog', { name: 'Open a card' });
const sessionList = () => screen.getByRole('dialog', { name: 'Add a session' });
const openCardPicker = () =>
  userEvent.click(screen.getByRole('button', { name: 'Open a card (Ctrl+K)' }));
const looseWaiting = sessionSummaryOf('0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d', {
  state: 'asking',
  projectName: 'infra',
  lastMessage: 'May I delete the cache?',
  lastActivityAt: '2026-12-01T12:00:00.000Z',
});
const pickerField = () => within(picker()).getByRole('combobox', { name: 'Find a card' });
const cardsLoaded = () => screen.findAllByRole('button', { name: /^(Sessions, )?2 need you$/ });
const statusBarNeedsYou = () => screen.findByRole('button', { name: '2 need you' });

const stubGrantedNotifications = () => {
  const shown: { title: string; onclick: (() => void) | null }[] = [];
  class StubNotification {
    static permission: NotificationPermission = 'granted';
    static requestPermission = () => Promise.resolve<NotificationPermission>('granted');
    title: string;
    onclick: (() => void) | null = null;
    constructor(title: string) {
      this.title = title;
      shown.push(this);
    }
  }
  vi.stubGlobal('Notification', StubNotification);
  vi.spyOn(window, 'focus').mockImplementation(() => undefined);
  localStorage.setItem('tracker.notify', 'on');
  return shown;
};

describe('Workbench', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    client.getTour.mockResolvedValue({ welcomeDismissed: true, demo: null });
    client.getAccess.mockResolvedValue(fullAccessView);
    client.getTelegramStatus.mockReturnValue(new Promise(() => undefined));
    client.listCards.mockResolvedValue(cards);
    client.listProjects.mockResolvedValue(projects);
    client.listSpaces.mockResolvedValue(spaces);
    client.listSessions.mockResolvedValue([]);
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    document.title = 'tracker';
  });

  it('asks for the system terminal look as soon as the board opens, before any terminal', () => {
    systemTheme.startLoadingSystemTerminalTheme.mockReset();
    render(<Workbench />);
    expect(systemTheme.startLoadingSystemTerminalTheme).toHaveBeenCalledOnce();
  });

  const explorer = () => screen.queryByRole('complementary', { name: 'Explorer' });
  const explorerRows = () =>
    within(screen.getByRole('tree', { name: 'Sessions' }))
      .getAllByRole('treeitem')
      .map((row) => row.getAttribute('aria-label')?.split(',')[0]);

  it('shows the Explorer beside the tabs by default with a resizable edge', async () => {
    startWithTabs([1, 3], 3);
    render(<Workbench />);
    await cardsLoaded();
    expect(explorer()).not.toBeNull();
    expect(explorerRows()).toEqual(['/a', 'Alpha asking', 'Alpha working']);
    expect(screen.getByRole('separator', { name: 'Resize the Explorer' })).toBeDefined();
    expect(
      within(explorer() as HTMLElement)
        .getByRole('treeitem', { name: /^Alpha working/ })
        .getAttribute('aria-selected'),
    ).toBe('true');
  });

  it('shows in the Explorer only the tabs and live sessions of the chosen space', async () => {
    startWithTabs([1, 2, 3], 1);
    localStorage.setItem('tracker.space', '1');
    client.listSessions.mockResolvedValue([
      sessionSummaryOf('alpha-loose', {
        title: 'Alpha loose',
        projectPath: '/a',
        lastActivityAt: '2026-12-01T10:30:00.000Z',
      }),
      sessionSummaryOf('beta-loose', { title: 'Beta loose', projectPath: '/b' }),
    ]);
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Space: Work' });
    await waitFor(() => {
      expect(explorerRows()).toEqual(['/a', 'Alpha asking', 'Alpha loose', 'Alpha working']);
    });
  });

  it('switches tabs and closes them from the Explorer', async () => {
    startWithTabs([1, 3], 1);
    render(<Workbench />);
    await cardsLoaded();
    const panel = explorer() as HTMLElement;
    await userEvent.click(within(panel).getByRole('treeitem', { name: /^Alpha working/ }));
    expect(cardEditor().textContent).toContain('editing card 3');
    const row = within(panel).getByRole('treeitem', { name: /^Alpha working/ });
    await userEvent.click(row.querySelector('.tree-row-close') as Element);
    expect(tabNames()).toEqual(['Alpha asking, needs you']);
  });

  it('hides and shows the Explorer from the tab bar, its header and Alt+E, remembering it', async () => {
    startWithTabs([1], 1);
    const { unmount } = render(<Workbench />);
    await cardsLoaded();
    const toggle = within(editor()).getByRole('button', { name: 'Explorer' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Hide the Explorer' }));
    expect(explorer()).toBeNull();
    expect(screen.queryByRole('separator', { name: 'Resize the Explorer' })).toBeNull();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('tracker.explorer')).toBe('hidden');
    unmount();
    render(<Workbench />);
    await cardsLoaded();
    expect(explorer()).toBeNull();
    await userEvent.click(within(editor()).getByRole('button', { name: 'Explorer' }));
    expect(explorer()).not.toBeNull();
    expect(press({ key: 'e', code: 'KeyE', altKey: true })).toBe(false);
    expect(explorer()).toBeNull();
    press({ key: 'e', code: 'KeyE', altKey: true });
    expect(explorer()).not.toBeNull();
  });

  it('remembers the width the Explorer is dragged or stepped to', async () => {
    render(<Workbench />);
    await cardsLoaded();
    const edge = screen.getByRole('separator', { name: 'Resize the Explorer' });
    expect(edge.getAttribute('aria-valuenow')).toBe('260');
    edge.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(edge.getAttribute('aria-valuenow')).toBe('280');
    expect(localStorage.getItem('tracker.explorerWidth')).toBe('280');
    expect((explorer() as HTMLElement).style.width).toBe('280px');
  });

  it('opens a tab for every card that needs you or works on the first visit, without taking focus', async () => {
    render(<Workbench />);
    await waitFor(() => {
      expect(tabNames()).toEqual([
        'Alpha asking, needs you',
        'Beta asking, needs you',
        'Alpha working, working',
      ]);
    });
    expect(client.listCards).toHaveBeenCalledWith(null);
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
    expect(cardEditor().dataset['focusOnLoad']).toBe('false');
  });

  it('opens no tabs by itself on load once tabs were stored', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    expect(tabNames()).toEqual([]);
  });

  it('opens tabs on the first visit only for the cards of the chosen space', async () => {
    localStorage.setItem('tracker.space', '2');
    render(<Workbench />);
    await waitFor(() => {
      expect(tabNames()).toEqual(['Beta asking, needs you']);
    });
  });

  it('waits for the spaces before opening tabs on the first visit', async () => {
    localStorage.setItem('tracker.space', '2');
    let answerSpaces: (value: typeof spaces) => void = () => undefined;
    client.listSpaces.mockReturnValue(
      new Promise((resolve) => {
        answerSpaces = resolve;
      }),
    );
    render(<Workbench />);
    await screen.findByRole('button', { name: '2 need you' });
    expect(tabNames()).toEqual([]);
    act(() => {
      answerSpaces(spaces);
    });
    await waitFor(() => {
      expect(tabNames()).toEqual(['Beta asking, needs you']);
    });
  });

  it('opens tabs on the first visit in all spaces even when the spaces cannot be loaded', async () => {
    client.listSpaces.mockRejectedValue(new Error('spaces are down'));
    render(<Workbench />);
    await waitFor(() => {
      expect(tabNames()).toEqual([
        'Alpha asking, needs you',
        'Beta asking, needs you',
        'Alpha working, working',
      ]);
    });
  });

  it('opens a tab when a session starts working, keeping the active tab', async () => {
    startWithTabs([1], 1);
    client.listCards.mockResolvedValue([...cards, summaryOf(4, { title: 'Fresh' })]);
    render(<Workbench />);
    await cardsLoaded();
    client.listCards.mockResolvedValue([
      ...cards,
      summaryOf(4, { title: 'Fresh', sessionState: 'working' }),
    ]);
    refreshEverything();
    await waitFor(() => {
      expect(tabNames()).toEqual(['Alpha asking, needs you', 'Fresh, working']);
    });
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('shows a tab opened by a session without focusing it when no tab was open', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    client.listCards.mockResolvedValue([
      ...cards,
      summaryOf(4, { title: 'Fresh', sessionState: 'working' }),
    ]);
    refreshEverything();
    expect(await within(editor()).findByText('editing card 4')).toBeDefined();
    expect(cardEditor().dataset['focusOnLoad']).toBe('false');
  });

  it('keeps a closed tab closed until its card next starts to need you', async () => {
    startWithTabs([3], 3);
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(within(editor()).getByRole('button', { name: 'Close Alpha working' }));
    client.listCards.mockResolvedValue(cards.map((summary) => ({ ...summary })));
    refreshEverything();
    await waitFor(() => {
      expect(client.listCards).toHaveBeenCalledTimes(2);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(tabNames()).toEqual([]);
    client.listCards.mockResolvedValue([
      cards[0],
      cards[1],
      summaryOf(3, { title: 'Alpha working', sessionState: 'asking' }),
    ]);
    refreshEverything();
    await waitFor(() => {
      expect(tabNames()).toEqual(['Alpha working, needs you']);
    });
  });

  it('opens the tab of a session in another space hidden, shown once that space is chosen', async () => {
    startWithTabs([], null);
    localStorage.setItem('tracker.space', '1');
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Sessions, 1 need you' });
    client.listCards.mockResolvedValue([
      ...cards,
      summaryOf(4, { title: 'Elsewhere', sessionState: 'working', projectId: 2 }),
    ]);
    refreshEverything();
    await waitFor(() => {
      expect(client.listCards).toHaveBeenCalledTimes(2);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('1 working')).toBeDefined();
    expect(tabNames()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Space: Work' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Home' }));
    expect(tabNames()).toEqual(['Elsewhere, working']);
  });

  it('filters the card picker by the chosen space and remembers the choice', async () => {
    startWithTabs([], null);
    const { unmount } = render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(await screen.findByRole('button', { name: 'Space: All spaces' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Work' }));
    expect(localStorage.getItem('tracker.space')).toBe('1');
    unmount();
    render(<Workbench />);
    expect(await screen.findByRole('button', { name: 'Space: Work' })).toBeDefined();
    await openCardPicker();
    expect(within(picker()).getByRole('option', { name: /Alpha asking/ })).toBeDefined();
    expect(within(picker()).queryByRole('option', { name: /Beta asking/ })).toBeNull();
  });

  it('switches the space from the card picker', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    await screen.findByRole('button', { name: 'Space: All spaces' });
    await openCardPicker();
    await userEvent.click(within(picker()).getByRole('option', { name: 'Switch space…' }));
    await userEvent.click(screen.getByRole('option', { name: 'Home' }));
    expect(screen.getByRole('button', { name: 'Space: Home' })).toBeDefined();
    expect(localStorage.getItem('tracker.space')).toBe('2');
    expect(within(picker()).queryByRole('option', { name: /Alpha asking/ })).toBeNull();
  });

  it('counts only the sessions of the chosen space in the page title and status bar', async () => {
    localStorage.setItem('tracker.space', '2');
    client.listSessions.mockResolvedValue([looseWaiting]);
    render(<Workbench />);
    await waitFor(() => {
      expect(document.title).toBe('(1) tracker');
    });
    expect(screen.getByRole('button', { name: '1 need you' })).toBeDefined();
    expect(screen.getByText('0 working')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Space: Home' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'All spaces' }));
    expect(screen.getByRole('button', { name: '3 need you' })).toBeDefined();
    expect(screen.getByText('1 working')).toBeDefined();
  });

  it('hides the tabs of another space and shows them again in their order on return', async () => {
    startWithTabs([1, 2, 3], 1);
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(await screen.findByRole('button', { name: 'Space: All spaces' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Work' }));
    expect(tabNames()).toEqual(['Alpha asking, needs you', 'Alpha working, working']);
    await userEvent.click(screen.getByRole('button', { name: 'Space: Work' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'All spaces' }));
    expect(tabNames()).toEqual([
      'Alpha asking, needs you',
      'Beta asking, needs you',
      'Alpha working, working',
    ]);
  });

  it('activates the tab last active in a space when switching back to it', async () => {
    startWithTabs([1, 2, 3], 2);
    render(<Workbench />);
    await cardsLoaded();
    const chooseSpace = async (from: string, to: string) => {
      await userEvent.click(screen.getByRole('button', { name: `Space: ${from}` }));
      await userEvent.click(screen.getByRole('menuitemradio', { name: to }));
    };
    await screen.findByRole('button', { name: 'Space: All spaces' });
    await chooseSpace('All spaces', 'Work');
    expect(cardEditor().textContent).toContain('editing card 1');
    await userEvent.click(within(editor()).getByRole('tab', { name: 'Alpha working, working' }));
    await chooseSpace('Work', 'All spaces');
    expect(cardEditor().textContent).toContain('editing card 2');
    await chooseSpace('All spaces', 'Work');
    expect(cardEditor().textContent).toContain('editing card 3');
    expect(
      within(editor()).getByRole('tab', { name: 'Alpha working, working', selected: true }),
    ).toBeDefined();
  });

  it('shows the empty editor in a space with no open tabs', async () => {
    startWithTabs([1], 1);
    localStorage.setItem('tracker.space', '2');
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Space: Home' });
    await waitFor(() => {
      expect(within(editor()).getByRole('region', { name: 'No card open' })).toBeDefined();
    });
    expect(tabNames()).toEqual([]);
  });

  it('jumps and closes among the tabs of the chosen space only', async () => {
    startWithTabs([2, 1, 3], 1);
    localStorage.setItem('tracker.space', '1');
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Space: Work' });
    await waitFor(() => {
      expect(tabNames()).toEqual(['Alpha asking, needs you', 'Alpha working, working']);
    });
    press({ key: '2', code: 'Digit2', altKey: true });
    expect(cardEditor().textContent).toContain('editing card 3');
    await userEvent.click(within(editor()).getByRole('button', { name: 'Close Alpha working' }));
    expect(cardEditor().textContent).toContain('editing card 1');
  });

  it('lists on + only the sessions of the chosen space and starts a new one in its first folder', async () => {
    startWithTabs([], null);
    localStorage.setItem('tracker.space', '1');
    client.listSessions.mockResolvedValue([
      sessionSummaryOf('alpha-session', {
        cardId: 3,
        cardTitle: 'Alpha working',
        projectPath: '/a',
      }),
      sessionSummaryOf('beta-session', { cardId: 2, cardTitle: 'Beta asking', projectPath: '/b' }),
    ]);
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Space: Work' });
    await userEvent.click(screen.getByRole('button', { name: 'Add a session' }));
    expect(
      within(sessionList())
        .getAllByRole('treeitem')
        .filter((row) => !row.hasAttribute('aria-expanded'))
        .map((row) => row.getAttribute('aria-label')),
    ).toEqual([expect.stringContaining('Alpha working')]);
    await userEvent.click(within(sessionList()).getByRole('button', { name: 'New session' }));
    expect(
      within(sessionList()).getByRole<HTMLInputElement>('combobox', { name: 'Folder' }).value,
    ).toBe('/a');
  });

  it('suggests the folder of the active tab for a new session', async () => {
    startWithTabs([1, 2], 2);
    render(<Workbench />);
    await waitFor(() => {
      expect(cardEditor().textContent).toContain('editing card 2');
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add a session' }));
    await userEvent.click(within(sessionList()).getByRole('button', { name: 'New session' }));
    expect(
      within(sessionList()).getByRole<HTMLInputElement>('combobox', { name: 'Folder' }).value,
    ).toBe('/b');
  });

  it('opens a card from the picker in a tab, handing it focus, and closes the tab again', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    await openCardPicker();
    await userEvent.click(within(picker()).getByRole('option', { name: /Alpha working/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(editor()).getByText('editing card 3')).toBeDefined();
    expect(cardEditor().dataset['focusOnLoad']).toBe('true');
    expect(within(editor()).getByRole('tab', { name: 'Alpha working, working' })).toBeDefined();
    expect(window.location.hash).toBe('#card/3');
    await userEvent.click(within(editor()).getByRole('button', { name: 'Close Alpha working' }));
    expect(within(editor()).queryByText('editing card 3')).toBeNull();
    expect(window.location.hash).toBe('');
  });

  it('opens the picker with Ctrl+K and returns focus on Escape', async () => {
    startWithTabs([1], 1);
    render(<Workbench />);
    await cardsLoaded();
    const tab = within(editor()).getByRole('tab', { name: 'Alpha asking, needs you' });
    tab.focus();
    expect(press({ key: 'k', code: 'KeyK', ctrlKey: true })).toBe(false);
    expect(document.activeElement).toBe(pickerField());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(tab);
  });

  it('returns focus to + when the card picker replaced the session list and closes', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    const plus = screen.getByRole('button', { name: 'Add a session' });
    await userEvent.click(plus);
    expect(press({ key: 'k', code: 'KeyK', ctrlKey: true })).toBe(false);
    expect(document.activeElement).toBe(pickerField());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(plus);
  });

  it('says why the session list could not load instead of loading forever', async () => {
    startWithTabs([], null);
    client.listSessions.mockRejectedValue(new Error('No such endpoint'));
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Add a session' }));
    expect((await within(sessionList()).findByRole('alert')).textContent).toBe(
      'Could not load the sessions: No such endpoint',
    );
  });

  it('opens the session list on a waiting session without a card from the empty editor', async () => {
    startWithTabs([], null);
    client.listCards.mockResolvedValue([summaryOf(3, { sessionState: 'working' })]);
    client.listSessions.mockResolvedValue([looseWaiting]);
    render(<Workbench />);
    await userEvent.click(
      await within(editor()).findByRole('button', { name: 'Open next that needs you' }),
    );
    const field = within(sessionList()).getByRole('combobox', { name: 'Find a session' });
    const activeId = field.getAttribute('aria-activedescendant') ?? '';
    expect(document.getElementById(activeId)?.textContent).toContain('May I delete the cache?');
  });

  it('opens the session list from the + button and the card picker from the status bar hint', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    const plus = screen.getByRole('button', { name: 'Add a session' });
    await userEvent.click(plus);
    expect(sessionList()).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(plus);
    await openCardPicker();
    expect(picker()).toBeDefined();
  });

  it('lists on + only the live sessions not shown in a tab', async () => {
    startWithTabs([1], 1);
    client.listSessions.mockResolvedValue([
      looseWaiting,
      sessionSummaryOf('in-tab', { cardId: 1, cardTitle: 'Alpha asking' }),
      sessionSummaryOf('elsewhere', { cardId: 3, cardTitle: 'Alpha working' }),
    ]);
    render(<Workbench />);
    await screen.findByRole('button', { name: '3 need you' });
    await userEvent.click(screen.getByRole('button', { name: 'Add a session' }));
    expect(
      within(sessionList())
        .getAllByRole('treeitem')
        .filter((row) => !row.hasAttribute('aria-expanded'))
        .map((row) => row.getAttribute('aria-label')),
    ).toEqual([expect.stringContaining('Alpha working'), expect.stringContaining('May I delete')]);
  });

  it('makes a card for a session without one chosen on +, and opens it in a tab', async () => {
    startWithTabs([], null);
    client.listSessions.mockResolvedValue([looseWaiting]);
    client.createCardForSession.mockResolvedValue({ card: { id: 8 } });
    render(<Workbench />);
    await screen.findByRole('button', { name: '3 need you' });
    await userEvent.click(screen.getByRole('button', { name: 'Add a session' }));
    await userEvent.click(within(sessionList()).getByRole('treeitem', { name: /May I delete/ }));
    expect(await within(editor()).findByText('editing card 8')).toBeDefined();
    expect(client.createCardForSession).toHaveBeenCalledWith(looseWaiting.session.id);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('counts waiting sessions without a card in the page title, status bar and Sessions badge', async () => {
    client.listSessions.mockResolvedValue([looseWaiting]);
    render(<Workbench />);
    await waitFor(() => {
      expect(document.title).toBe('(3) tracker');
    });
    expect(screen.getByRole('button', { name: '3 need you' })).toBeDefined();
    expect(screen.getByRole('button', { name: /Sessions, 3 need you/ })).toBeDefined();
  });

  it('opens the session list on the waiting session when only a session without a card needs you', async () => {
    startWithTabs([], null);
    client.listCards.mockResolvedValue([summaryOf(3, { sessionState: 'working' })]);
    client.listSessions.mockResolvedValue([
      sessionSummaryOf('quiet', { lastActivityAt: '2026-12-01T13:00:00.000Z' }),
      looseWaiting,
    ]);
    render(<Workbench />);
    await userEvent.click(await screen.findByRole('button', { name: '1 need you' }));
    const field = within(sessionList()).getByRole('combobox', { name: 'Find a session' });
    const activeId = field.getAttribute('aria-activedescendant') ?? '';
    expect(document.getElementById(activeId)?.textContent).toContain('May I delete');
  });

  it('closes the tab of a card the server no longer has', async () => {
    startWithTabs([], null);
    window.history.replaceState(null, '', '/#card/3');
    render(<Workbench />);
    await userEvent.click(within(editor()).getByRole('button', { name: 'Report missing' }));
    expect(within(editor()).queryByText('editing card 3')).toBeNull();
    expect(within(editor()).queryByRole('tab')).toBeNull();
  });

  it('titles a tab by its card number when the card is missing from the list', async () => {
    startWithTabs([], null);
    window.history.replaceState(null, '', '/#card/9');
    render(<Workbench />);
    await cardsLoaded();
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
    startWithTabs([1, 3], 3);
    render(<Workbench />);
    await userEvent.click(
      await within(editor()).findByRole('tab', { name: 'Alpha asking, needs you' }),
    );
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('says how to open a card, shows the shortcuts and opens the first card that needs you from the empty editor', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    const empty = screen.getByRole('region', { name: 'No card open' });
    expect(empty.textContent).toContain('Add a session with + or open a card with Ctrl+K');
    expect(within(empty).getByText('Open a card')).toBeDefined();
    expect(within(empty).queryByText('Ctrl+B')).toBeNull();
    await userEvent.click(
      await within(empty).findByRole('button', { name: 'Open next that needs you' }),
    );
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('offers no next card from the empty editor when nothing needs you', async () => {
    startWithTabs([], null);
    client.listCards.mockResolvedValue([summaryOf(3, { sessionState: 'working' })]);
    render(<Workbench />);
    await screen.findByText('1 working');
    expect(within(editor()).queryByRole('button', { name: 'Open next that needs you' })).toBeNull();
  });

  it('opens a card created from the picker in a tab, in the project of the chosen space', async () => {
    startWithTabs([], null);
    localStorage.setItem('tracker.space', '2');
    client.createCard.mockResolvedValue({ card: { id: 7 } });
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Space: Home' });
    await openCardPicker();
    await userEvent.type(pickerField(), 'Fresh{Enter}');
    expect(await within(editor()).findByText('editing card 7')).toBeDefined();
    expect(client.createCard).toHaveBeenCalledWith({ projectId: 2, title: 'Fresh' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the failure when the projects cannot be loaded', async () => {
    client.listProjects.mockRejectedValue(new Error('The server answered 500'));
    render(<Workbench />);
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
  });

  it('says to restart or update trk when the board refuses a newer database', async () => {
    const newer = 'The tracker database is newer than this trk; restart trk board / update trk';
    client.listCards.mockRejectedValue(new Error(newer));
    render(<Workbench />);
    expect((await screen.findByRole('alert')).textContent).toBe(newer);
  });

  it('keeps the tabs titled when a later refresh fails', async () => {
    startWithTabs([1], 1);
    render(<Workbench />);
    await cardsLoaded();
    client.listProjects.mockRejectedValue(new Error('The server answered 500'));
    client.listCards.mockRejectedValue(new Error('The server answered 500'));
    refreshEverything();
    expect((await screen.findAllByText('The server answered 500')).length).toBeGreaterThan(0);
    expect(within(editor()).getByRole('tab', { name: 'Alpha asking, needs you' })).toBeDefined();
  });

  it('says it is loading until the cards arrive', async () => {
    client.listCards.mockReturnValue(new Promise(() => undefined));
    render(<Workbench />);
    expect(await screen.findByRole('status')).toBeDefined();
  });

  it('shows all spaces when the remembered space no longer exists', async () => {
    localStorage.setItem('tracker.space', '9');
    render(<Workbench />);
    expect(await screen.findByRole('button', { name: 'Space: All spaces' })).toBeDefined();
  });

  it('forgets a deleted space so a new space taking its id is not chosen by itself', async () => {
    localStorage.setItem('tracker.space', '9');
    render(<Workbench />);
    await waitFor(() => {
      expect(localStorage.getItem('tracker.space')).toBe('');
    });
    client.listSpaces.mockResolvedValue([
      ...spaces,
      { id: 9, name: 'Play', folders: ['/b'], createdAt: '2026-12-02T10:00:00.000Z' },
    ]);
    refreshEverything();
    await userEvent.click(await screen.findByRole('button', { name: 'Space: All spaces' }));
    expect(await screen.findByRole('menuitemradio', { name: 'Play' })).toBeDefined();
    expect(
      screen.getByRole('menuitemradio', { name: 'All spaces' }).getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('opens the first card that needs you from the status bar', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await userEvent.click(await statusBarNeedsYou());
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('moves focus to the newly active tab after closing a tab with its ×', async () => {
    startWithTabs([1, 3], 3);
    render(<Workbench />);
    await userEvent.click(
      await within(editor()).findByRole('button', { name: 'Close Alpha working' }),
    );
    expect(document.activeElement).toBe(
      within(editor()).getByRole('tab', { name: 'Alpha asking, needs you' }),
    );
  });

  it('moves focus to the empty editor after closing the last tab with its ×', async () => {
    startWithTabs([3], 3);
    render(<Workbench />);
    await userEvent.click(
      await within(editor()).findByRole('button', { name: 'Close Alpha working' }),
    );
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'No card open' }));
  });

  it('leaves keys that are not shortcuts, Ctrl+B among them, to the browser', () => {
    render(<Workbench />);
    expect(press({ key: 'w', code: 'KeyW' })).toBe(true);
    expect(press({ key: 'c', code: 'KeyC', ctrlKey: true })).toBe(true);
    expect(press({ key: 'b', code: 'KeyB', ctrlKey: true })).toBe(true);
  });

  it('activates tabs by their position with Alt and a digit, handing focus to the editor', async () => {
    startWithTabs([1, 3], 3);
    render(<Workbench />);
    await userEvent.click(
      await within(editor()).findByRole('tab', { name: 'Alpha asking, needs you' }),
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
    startWithTabs([1, 3], 3);
    render(<Workbench />);
    await cardsLoaded();
    expect(press({ key: 'w', code: 'KeyW', altKey: true })).toBe(false);
    expect(within(editor()).queryByRole('tab', { name: 'Alpha working, working' })).toBeNull();
    expect(document.activeElement).toBe(
      within(editor()).getByRole('tab', { name: 'Alpha asking, needs you' }),
    );
  });

  it('opens the session settings of the active tab with Alt+comma', async () => {
    startWithTabs([1, 3], 3);
    render(<Workbench />);
    await cardsLoaded();
    expect(press({ key: ',', code: 'Comma', altKey: true })).toBe(false);
    expect(screen.getByRole('dialog', { name: 'Session settings' })).toBeDefined();
  });

  it('keeps showing why a pause was refused after the tab of that card is closed', async () => {
    const working = cards[2];
    const session = working?.currentSession;
    if (working === undefined || session === null || session === undefined) {
      throw new Error('no working card');
    }
    const attachable = { ...session, tmuxTarget: 'trk-3', tmuxSocket: 'sock' };
    client.listCards.mockResolvedValue([
      ...cards.slice(0, 2),
      { ...working, latestSession: attachable, currentSession: attachable },
    ]);
    client.pauseSession.mockRejectedValue(new Error('The session pane runs another program'));
    startWithTabs([1, 3], 3);
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(
      within(editor()).getByRole('button', { name: 'Session settings of Alpha working' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Pause now' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The session pane runs another program',
    );
    press({ key: 'w', code: 'KeyW', altKey: true });
    expect(within(editor()).queryByRole('tab', { name: 'Alpha working, working' })).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('The session pane runs another program');
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the Telegram notice of a launch as a toast', async () => {
    render(<Workbench />);
    await cardsLoaded();
    act(() => {
      announceLaunchNotice('Started without a Telegram bot: the account already has 20 bots');
    });
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Started without a Telegram bot: the account already has 20 bots',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('moves the active tab with Alt+Shift and an arrow and remembers the order', async () => {
    startWithTabs([1, 2, 3], 2);
    render(<Workbench />);
    await cardsLoaded();
    expect(press({ key: 'ArrowRight', code: 'ArrowRight', altKey: true, shiftKey: true })).toBe(
      false,
    );
    expect(tabNames()).toEqual([
      'Alpha asking, needs you',
      'Alpha working, working',
      'Beta asking, needs you',
    ]);
    expect(press({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true, shiftKey: true })).toBe(
      false,
    );
    press({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true, shiftKey: true });
    expect(JSON.parse(localStorage.getItem('tracker.tabs') ?? 'null')).toEqual({
      open: [2, 1, 3],
      activeBySpace: { all: 2 },
    });
  });

  it('keeps the first tab of a space active when Alt+Shift and an arrow move it', async () => {
    startWithTabs([2, 1, 3], null);
    localStorage.setItem('tracker.space', '1');
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Space: Work' });
    await waitFor(() => {
      expect(cardEditor().textContent).toContain('editing card 1');
    });
    press({ key: 'ArrowRight', code: 'ArrowRight', altKey: true, shiftKey: true });
    expect(tabNames()).toEqual(['Alpha working, working', 'Alpha asking, needs you']);
    expect(cardEditor().textContent).toContain('editing card 1');
  });

  it('switches to the space of a card put in the address', async () => {
    startWithTabs([1], 1);
    localStorage.setItem('tracker.space', '1');
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Space: Work' });
    await waitFor(() => {
      expect(cardEditor().textContent).toContain('editing card 1');
    });
    act(() => {
      window.history.pushState(null, '', '/#card/2');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('button', { name: 'Space: Home' })).toBeDefined();
    expect(cardEditor().textContent).toContain('editing card 2');
    expect(window.location.hash).toBe('#card/2');
  });

  it('switches to the space of a card named by the address on load', async () => {
    startWithTabs([1], 1);
    localStorage.setItem('tracker.space', '1');
    window.history.replaceState(null, '', '/#card/2');
    render(<Workbench />);
    expect(await screen.findByRole('button', { name: 'Space: Home' })).toBeDefined();
    await waitFor(() => {
      expect(cardEditor().textContent).toContain('editing card 2');
    });
    expect(window.location.hash).toBe('#card/2');
  });

  it('forgets the active tab remembered for a space that is gone', async () => {
    localStorage.setItem(
      'tracker.tabs',
      JSON.stringify({ open: [1, 2], activeBySpace: { all: 1, 1: 1, 9: 2 } }),
    );
    render(<Workbench />);
    await cardsLoaded();
    await waitFor(() => {
      expect(JSON.parse(localStorage.getItem('tracker.tabs') ?? 'null')).toEqual({
        open: [1, 2],
        activeBySpace: { all: 1, 1: 1 },
      });
    });
  });

  it('leaves Alt+Shift and an arrow to the page when the active tab is already at that end', async () => {
    startWithTabs([1, 3], 3);
    render(<Workbench />);
    await cardsLoaded();
    expect(press({ key: 'ArrowRight', code: 'ArrowRight', altKey: true, shiftKey: true })).toBe(
      true,
    );
  });

  it('leaves Alt+W to the page when no tab is open', () => {
    startWithTabs([], null);
    render(<Workbench />);
    expect(press({ key: 'w', code: 'KeyW', altKey: true })).toBe(true);
    expect(screen.getByRole('region', { name: 'No card open' })).toBeDefined();
  });

  it('leaves Alt and a digit to the page when there is no such tab', async () => {
    startWithTabs([1, 3], 3);
    render(<Workbench />);
    await cardsLoaded();
    expect(press({ key: '5', code: 'Digit5', altKey: true })).toBe(true);
  });

  it('leaves Alt+N to the page when no card needs you', async () => {
    client.listCards.mockResolvedValue([summaryOf(3, { sessionState: 'working' })]);
    render(<Workbench />);
    await screen.findByText('1 working');
    expect(press({ key: 'n', code: 'KeyN', altKey: true })).toBe(true);
  });

  it('opens the cards that need you in turn with Alt+N', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    press({ key: 'n', code: 'KeyN', altKey: true });
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
    press({ key: 'n', code: 'KeyN', altKey: true });
    expect(within(editor()).getByText('editing card 2')).toBeDefined();
    press({ key: 'n', code: 'KeyN', altKey: true });
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('ignores the Alt shortcuts while typing in a text field but still opens the picker', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    const field = document.createElement('input');
    document.body.append(field);
    try {
      field.focus();
      expect(press({ key: 'n', code: 'KeyN', altKey: true })).toBe(true);
      expect(within(editor()).queryByText('editing card 1')).toBeNull();
      expect(press({ key: 'k', code: 'KeyK', ctrlKey: true })).toBe(false);
      expect(picker()).toBeDefined();
    } finally {
      field.remove();
    }
  });

  it('leaves Ctrl+K to the terminal while it has focus but takes Alt+N', async () => {
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    const terminal = document.createElement('div');
    terminal.className = 'xterm';
    const terminalInput = document.createElement('textarea');
    terminal.append(terminalInput);
    document.body.append(terminal);
    try {
      terminalInput.focus();
      expect(press({ key: 'k', code: 'KeyK', ctrlKey: true })).toBe(true);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(press({ key: 'n', code: 'KeyN', altKey: true })).toBe(false);
      expect(within(editor()).getByText('editing card 1')).toBeDefined();
      expect(press({ key: 'Dead', code: 'KeyN', altKey: true })).toBe(true);
      expect(within(editor()).getByText('editing card 1')).toBeDefined();
    } finally {
      terminal.remove();
    }
  });
});

describe('Workbench views', () => {
  const view = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
  const currentView = () =>
    within(screen.getByRole('navigation', { name: 'Views' }))
      .getAllByRole('button')
      .find((button) => button.getAttribute('aria-current') === 'page')
      ?.getAttribute('aria-label');

  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    client.getTour.mockResolvedValue({ welcomeDismissed: true, demo: null });
    client.getAccess.mockResolvedValue(fullAccessView);
    client.getTelegramStatus.mockReturnValue(new Promise(() => undefined));
    client.listCards.mockResolvedValue(cards);
    client.listProjects.mockResolvedValue(projects);
    client.listSpaces.mockResolvedValue(spaces);
    client.listSessions.mockResolvedValue([]);
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('starts on the sessions view and shows the sessions that need you on its badge', async () => {
    render(<Workbench />);
    expect(await screen.findByRole('button', { name: 'Sessions, 2 need you' })).toBeDefined();
    expect(currentView()).toBe('Sessions, 2 need you');
  });

  it('switches views from the activity bar, keeping the open card mounted, with the view in the address', async () => {
    startWithTabs([1], 1);
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(view('Dashboard'));
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeDefined();
    expect(window.location.hash).toBe('#dashboard');
    expect(screen.queryByRole('region', { name: 'Card editor' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Card editor', hidden: true })).toBeDefined();
    await userEvent.click(view('Settings'));
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeDefined();
    expect(window.location.hash).toBe('#settings/appearance');
    await userEvent.click(view('Sessions'));
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
    expect(window.location.hash).toBe('#card/1');
    expect(screen.getByRole('contentinfo')).toBeDefined();
  });

  it('shows a limited device only the dashboard and sessions and leaves a refused view', async () => {
    client.getAccess.mockResolvedValue({
      viewer: 'remote',
      permissions: { ...fullAccessView.permissions, access: 'limited', canCreateSessions: false },
    });
    window.history.replaceState(null, '', '/#settings/appearance');
    render(<Workbench />);
    await waitFor(() => {
      expect(
        within(screen.getByRole('navigation', { name: 'Views' }))
          .getAllByRole('button')
          .map((button) => button.getAttribute('aria-label')),
      ).toEqual(['Dashboard', expect.stringMatching(/^Sessions/) as unknown, 'Sign out']);
    });
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).toBeNull();
    await waitFor(() => {
      expect(currentView()).toMatch(/^Sessions/);
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add a session' }));
    expect(screen.queryByRole('button', { name: 'New session' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'All sessions on this machine' })).toBeNull();
  });

  it('lets a paired device sign out after asking, and never the board machine', async () => {
    client.getAccess.mockResolvedValue({ ...fullAccessView, viewer: 'remote' });
    const { unmount } = render(<Workbench />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    const dialog = screen.getByRole('dialog', { name: 'Sign out of this board?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Sign out of this board?' })).toBeNull();
    unmount();
    client.getAccess.mockResolvedValue({ ...fullAccessView, viewer: 'local' });
    render(<Workbench />);
    await waitFor(() => {
      expect(client.getAccess).toHaveBeenCalled();
    });
    await cardsLoaded();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });

  it('offers a limited device only its allowed folders for a new session', async () => {
    client.getAccess.mockResolvedValue({
      viewer: 'remote',
      permissions: {
        ...fullAccessView.permissions,
        access: 'limited',
        allowedFolders: ['/home/someone/work'],
      },
    });
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Add a session' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New session' }));
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Folder' }).value).toBe(
      '/home/someone/work',
    );
    expect(
      screen.getByText('This device starts sessions only in /home/someone/work.'),
    ).toBeDefined();
  });

  it('welcomes a full-access device on its first visit and walks it to the demo card', async () => {
    client.getTour.mockResolvedValue({ welcomeDismissed: false, demo: null });
    client.saveWelcomeDismissed.mockResolvedValue({ welcomeDismissed: true, demo: null });
    client.startTourDemo.mockResolvedValue({
      welcomeDismissed: false,
      demo: { spaceId: 1, cardId: 1 },
    });
    render(<Workbench />);
    await cardsLoaded();
    const welcome = await screen.findByRole('dialog', { name: 'Welcome to tracker' });
    await userEvent.click(within(welcome).getByRole('button', { name: 'Take the tour' }));
    expect(client.startTourDemo).toHaveBeenCalledOnce();
    expect(client.saveWelcomeDismissed).toHaveBeenCalledWith(true);
    expect(await screen.findByRole('heading', { name: 'Your demo session' })).toBeDefined();
    await waitFor(() => {
      expect(window.location.hash).toBe('#card/1');
    });
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('heading', { name: 'Your demo session' })).toBeNull();
  });

  it('shows the welcome again on the next visit after Not now', async () => {
    client.getTour.mockResolvedValue({ welcomeDismissed: false, demo: null });
    const first = render(<Workbench />);
    const welcome = await screen.findByRole('dialog', { name: 'Welcome to tracker' });
    await userEvent.click(within(welcome).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog', { name: 'Welcome to tracker' })).toBeNull();
    expect(client.saveWelcomeDismissed).not.toHaveBeenCalled();
    first.unmount();
    render(<Workbench />);
    expect(await screen.findByRole('dialog', { name: 'Welcome to tracker' })).toBeDefined();
  });

  it('does not welcome a board where the welcome was dismissed', async () => {
    render(<Workbench />);
    await cardsLoaded();
    await waitFor(() => {
      expect(client.getTour).toHaveBeenCalled();
    });
    expect(screen.queryByRole('dialog', { name: 'Welcome to tracker' })).toBeNull();
  });

  it('never welcomes a limited device nor asks the board about the tour', async () => {
    client.getTour.mockResolvedValue({ welcomeDismissed: false, demo: null });
    client.getAccess.mockResolvedValue({
      viewer: 'remote',
      permissions: { ...fullAccessView.permissions, access: 'limited' },
    });
    render(<Workbench />);
    await cardsLoaded();
    await waitFor(() => {
      expect(client.getAccess).toHaveBeenCalled();
    });
    expect(screen.queryByRole('dialog', { name: 'Welcome to tracker' })).toBeNull();
    expect(client.getTour).not.toHaveBeenCalled();
  });

  it('opens the welcome again from Take the tour in Settings', async () => {
    window.history.replaceState(null, '', '/#settings/appearance');
    render(<Workbench />);
    await userEvent.click(await screen.findByRole('button', { name: 'Take the tour' }));
    expect(await screen.findByRole('dialog', { name: 'Welcome to tracker' })).toBeDefined();
  });

  it('opens the Remote view from the activity bar with the view in the address', async () => {
    client.getRemoteStatus.mockReturnValue(new Promise(() => undefined));
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(view('Remote'));
    expect(screen.getByRole('heading', { level: 1, name: 'Remote' })).toBeDefined();
    expect(screen.getByRole('region', { name: 'Remote access' })).toBeDefined();
    expect(window.location.hash).toBe('#remote/access');
  });

  it('opens the Remote view at the category a link names', async () => {
    client.getRemoteStatus.mockReturnValue(new Promise(() => undefined));
    render(<Workbench />);
    await cardsLoaded();
    act(() => {
      window.history.pushState(null, '', '/#remote/telegram');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(currentView()).toBe('Remote');
    expect(screen.getByRole('region', { name: 'Telegram' })).toBeDefined();
    expect(screen.queryByRole('region', { name: 'Remote access' })).toBeNull();
    expect(window.location.hash).toBe('#remote/telegram');
  });

  it('opens the Remote category named in the address it starts from', async () => {
    client.getRemoteStatus.mockReturnValue(new Promise(() => undefined));
    window.history.replaceState(null, '', '/#remote/server');
    render(<Workbench />);
    await cardsLoaded();
    expect(currentView()).toBe('Remote');
    expect(screen.getByRole('region', { name: 'Your own server' })).toBeDefined();
    expect(window.location.hash).toBe('#remote/server');
  });

  it('opens on the view named in the address and follows the address', async () => {
    startWithTabs([1], 1);
    window.history.replaceState(null, '', '/#dashboard');
    render(<Workbench />);
    await cardsLoaded();
    expect(currentView()).toBe('Dashboard');
    expect(window.location.hash).toBe('#dashboard');
    act(() => {
      window.history.pushState(null, '', '/#settings');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(currentView()).toBe('Settings');
    act(() => {
      window.history.pushState(null, '', '/#card/3');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(currentView()).toMatch(/^Sessions/);
    expect(within(editor()).getByText('editing card 3')).toBeDefined();
  });

  it('opens the card named by a hash change even when the address was rewritten meanwhile', async () => {
    startWithTabs([7], 7);
    window.history.replaceState(null, '', '/#dashboard');
    render(<Workbench />);
    await cardsLoaded();
    act(() => {
      window.history.replaceState(null, '', '/#card/7');
      window.dispatchEvent(
        new HashChangeEvent('hashchange', {
          oldURL: 'http://localhost:3000/#dashboard',
          newURL: 'http://localhost:3000/#card/3',
        }),
      );
    });
    expect(currentView()).toMatch(/^Sessions/);
    expect(within(editor()).getByText('editing card 3')).toBeDefined();
    expect(window.location.hash).toBe('#card/3');
  });

  it('opens a card from the dashboard in its tab on the sessions view', async () => {
    startWithTabs([], null);
    window.history.replaceState(null, '', '/#dashboard');
    render(<Workbench />);
    await userEvent.click(await screen.findByRole('button', { name: 'Beta asking, needs you' }));
    expect(currentView()).toMatch(/^Sessions/);
    expect(within(editor()).getByRole('tab', { name: 'Beta asking, needs you' })).toBeDefined();
    expect(within(editor()).getByText('editing card 2')).toBeDefined();
    expect(window.location.hash).toBe('#card/2');
  });

  it('shows on the Dashboard only the cards of the chosen space', async () => {
    startWithTabs([], null);
    localStorage.setItem('tracker.space', '1');
    window.history.replaceState(null, '', '/#dashboard');
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Space: Work' });
    const needsYou = screen.getByRole('region', { name: 'Needs you' });
    expect(within(needsYou).getByText('Alpha asking')).toBeDefined();
    expect(within(needsYou).queryByText('Beta asking')).toBeNull();
  });

  it('opens a card picked on another view on the sessions view', async () => {
    startWithTabs([], null);
    window.history.replaceState(null, '', '/#settings');
    render(<Workbench />);
    await cardsLoaded();
    expect(press({ key: 'k', code: 'KeyK', ctrlKey: true })).toBe(false);
    await userEvent.click(within(picker()).getByRole('option', { name: /Alpha working/ }));
    expect(currentView()).toMatch(/^Sessions/);
    expect(within(editor()).getByText('editing card 3')).toBeDefined();
  });

  it('goes to a tab with Alt and a digit from another view but leaves Alt+W to the page there', async () => {
    startWithTabs([1, 3], 1);
    window.history.replaceState(null, '', '/#dashboard');
    render(<Workbench />);
    await cardsLoaded();
    expect(press({ key: 'w', code: 'KeyW', altKey: true })).toBe(true);
    expect(press({ key: '2', code: 'Digit2', altKey: true })).toBe(false);
    expect(currentView()).toMatch(/^Sessions/);
    expect(within(editor()).getAllByRole('tab')).toHaveLength(2);
    expect(within(editor()).getByText('editing card 3')).toBeDefined();
  });

  it('opens the first card that needs you from the status bar on another view', async () => {
    startWithTabs([], null);
    window.history.replaceState(null, '', '/#settings');
    render(<Workbench />);
    await userEvent.click(await statusBarNeedsYou());
    expect(currentView()).toMatch(/^Sessions/);
    expect(within(editor()).getByText('editing card 1')).toBeDefined();
  });

  it('keeps focus in the editor when the active card is opened from the dashboard', async () => {
    startWithTabs([1], 1);
    window.history.replaceState(null, '', '/#dashboard');
    render(<Workbench />);
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha asking, needs you' }));
    expect(currentView()).toMatch(/^Sessions/);
    expect(document.activeElement).toBe(
      within(editor()).getByRole('tab', { name: 'Alpha asking, needs you' }),
    );
  });

  it('notifies when a session starts waiting and opens that card from the notification', async () => {
    const shown: { title: string; onclick: (() => void) | null }[] = [];
    class StubNotification {
      static permission: NotificationPermission = 'default';
      static requestPermission = () => {
        StubNotification.permission = 'granted';
        return Promise.resolve<NotificationPermission>('granted');
      };
      title: string;
      onclick: (() => void) | null = null;
      constructor(title: string) {
        this.title = title;
        shown.push(this);
      }
    }
    vi.stubGlobal('Notification', StubNotification);
    vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    startWithTabs([1], 1);
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Desktop notifications' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Desktop notifications' }).ariaPressed).toBe(
        'true',
      );
    });
    client.listCards.mockResolvedValue([
      ...cards,
      summaryOf(4, { title: 'Fresh', sessionState: 'asking' }),
    ]);
    refreshEverything();
    await waitFor(() => {
      expect(shown.map((entry) => entry.title)).toEqual(['Fresh needs you']);
    });
    act(() => {
      shown[0]?.onclick?.();
    });
    await waitFor(() => {
      expect(
        within(editor()).getByRole('tab', { name: 'Fresh, needs you', selected: true }),
      ).toBeDefined();
    });
    vi.unstubAllGlobals();
  });

  it('switches to the space of a card opened from its notification', async () => {
    const shown = stubGrantedNotifications();
    localStorage.setItem('tracker.space', '1');
    startWithTabs([1], 1);
    render(<Workbench />);
    await screen.findByRole('button', { name: '1 need you' });
    client.listCards.mockResolvedValue([
      ...cards,
      summaryOf(4, { title: 'Fresh', sessionState: 'asking', projectId: 2 }),
    ]);
    refreshEverything();
    await waitFor(() => {
      expect(shown.map((entry) => entry.title)).toEqual(['Fresh needs you']);
    });
    expect(tabNames()).toEqual(['Alpha asking, needs you']);
    act(() => {
      shown[0]?.onclick?.();
    });
    expect(screen.getByRole('button', { name: 'Space: Home' })).toBeDefined();
    expect(
      within(editor()).getByRole('tab', { name: 'Fresh, needs you', selected: true }),
    ).toBeDefined();
    expect(tabNames()).toEqual(['Fresh, needs you']);
    vi.unstubAllGlobals();
  });

  it('switches to all spaces to open a card that no space holds', async () => {
    const shown = stubGrantedNotifications();
    localStorage.setItem('tracker.space', '1');
    startWithTabs([], null);
    client.listProjects.mockResolvedValue([...projects, { id: 3, name: 'loose', path: '/c' }]);
    render(<Workbench />);
    await screen.findByRole('button', { name: '1 need you' });
    client.listCards.mockResolvedValue([
      ...cards,
      summaryOf(4, { title: 'Loose', sessionState: 'asking', projectId: 3 }),
    ]);
    refreshEverything();
    await waitFor(() => {
      expect(shown.map((entry) => entry.title)).toEqual(['Loose needs you']);
    });
    act(() => {
      shown[0]?.onclick?.();
    });
    expect(screen.getByRole('button', { name: 'Space: All spaces' })).toBeDefined();
    expect(
      within(editor()).getByRole('tab', { name: 'Loose, needs you', selected: true }),
    ).toBeDefined();
    vi.unstubAllGlobals();
  });

  it('notifies when a session without a card starts waiting and opens the session list on it', async () => {
    const shown = stubGrantedNotifications();
    startWithTabs([], null);
    client.listSessions.mockResolvedValue([
      sessionSummaryOf('quiet', { lastActivityAt: '2026-12-01T13:00:00.000Z' }),
    ]);
    render(<Workbench />);
    await cardsLoaded();
    client.listSessions.mockResolvedValue([
      sessionSummaryOf('quiet', { lastActivityAt: '2026-12-01T13:00:00.000Z' }),
      looseWaiting,
    ]);
    refreshEverything();
    await waitFor(() => {
      expect(shown.map((entry) => entry.title)).toEqual(['infra needs you']);
    });
    act(() => {
      shown[0]?.onclick?.();
    });
    const field = within(screen.getByRole('dialog', { name: 'Add a session' })).getByRole(
      'combobox',
      { name: 'Find a session' },
    );
    const activeId = field.getAttribute('aria-activedescendant') ?? '';
    expect(document.getElementById(activeId)?.textContent).toContain('May I delete');
    vi.unstubAllGlobals();
  });
});

const phoneUsage = {
  fiveHour: { usedPercent: 40, resetsAt: '2026-12-05T15:00:00.000Z' },
  sevenDay: { usedPercent: 20, resetsAt: '2026-12-09T09:00:00.000Z' },
  observedAt: new Date().toISOString(),
};

describe('Workbench on a phone', () => {
  const rememberedPane = (cardId: number) => phonePaneOf(phonePanesSetting.read(), cardId);

  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    client.getTour.mockResolvedValue({ welcomeDismissed: true, demo: null });
    client.getAccess.mockResolvedValue(fullAccessView);
    client.getTelegramStatus.mockReturnValue(new Promise(() => undefined));
    client.listCards.mockResolvedValue(cards);
    client.listProjects.mockResolvedValue(projects);
    client.listSpaces.mockResolvedValue(spaces);
    client.listSessions.mockResolvedValue([]);
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    startWithTabs([], null);
    emulateScreenWidth(390);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the card picker from the search button of the bottom tab bar', async () => {
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(
      within(screen.getByRole('navigation', { name: 'Views' })).getByRole('button', {
        name: 'Open a card',
      }),
    );
    expect(picker()).toBeDefined();
  });

  const switcher = () => screen.getByRole('dialog', { name: 'Sessions' });
  const switcherRows = () =>
    [...switcher().querySelectorAll('.session-switcher-entry')].map((button) =>
      button.getAttribute('aria-label'),
    );
  const openSwitcher = async () => {
    await userEvent.click(within(editor()).getByRole('button', { name: 'Switch session' }));
  };

  it('shows no Explorer on a phone, even when it is shown on the desktop', async () => {
    startWithTabs([1, 3], 1);
    localStorage.setItem('tracker.explorer', 'shown');
    render(<Workbench />);
    await cardsLoaded();
    expect(screen.queryByRole('complementary', { name: 'Explorer' })).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();
    expect(press({ key: 'e', code: 'KeyE', altKey: true })).toBe(true);
  });

  it('shows no tab strip on a phone', async () => {
    startWithTabs([1, 3], 1);
    render(<Workbench />);
    await cardsLoaded();
    expect(within(editor()).queryByRole('tablist')).toBeNull();
    expect(within(editor()).queryByRole('button', { name: 'Add a session' })).toBeNull();
    expect(cardEditor().textContent).toContain('editing card 1');
  });

  it('lists only the open cards of the chosen space in the session switcher', async () => {
    startWithTabs([1, 2, 3], 2);
    localStorage.setItem('tracker.space', '1');
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Sessions, 1 need you' });
    await waitFor(() => {
      expect(cardEditor().textContent).toContain('editing card 1');
    });
    await openSwitcher();
    expect(switcherRows()).toEqual(['Alpha asking, needs you', 'Alpha working, working']);
    expect(
      within(switcher())
        .getByRole('button', { name: 'Alpha asking, needs you' })
        .getAttribute('aria-current'),
    ).toBe('true');
  });

  it('switches to a session from the switcher and closes it', async () => {
    startWithTabs([1, 3], 1);
    render(<Workbench />);
    await cardsLoaded();
    await openSwitcher();
    await userEvent.click(
      within(switcher()).getByRole('button', { name: 'Alpha working, working' }),
    );
    expect(screen.queryByRole('dialog', { name: 'Sessions' })).toBeNull();
    expect(cardEditor().textContent).toContain('editing card 3');
  });

  it('offers the active card a header that opens the switcher while it loads', async () => {
    startWithTabs([1, 3], 1);
    render(<Workbench />);
    await cardsLoaded();
    const header = within(screen.getByTestId('pending-header')).getByRole('button', {
      name: 'Alpha asking, needs you',
    });
    expect(header.getAttribute('aria-haspopup')).toBe('dialog');
    await userEvent.click(header);
    expect(switcherRows()).toEqual(['Alpha asking, needs you', 'Alpha working, working']);
  });

  it('asks the editor of a session picked in the switcher to focus its switch', async () => {
    startWithTabs([1, 3], 1);
    render(<Workbench />);
    await cardsLoaded();
    expect(cardEditor().getAttribute('data-focus-switch-on-load')).toBe('false');
    await openSwitcher();
    await userEvent.click(
      within(switcher()).getByRole('button', { name: 'Alpha working, working' }),
    );
    expect(cardEditor().getAttribute('data-focus-switch-on-load')).toBe('true');
  });

  it('closes a tab from the switcher and keeps the switcher open', async () => {
    startWithTabs([1, 3], 1);
    render(<Workbench />);
    await cardsLoaded();
    await openSwitcher();
    await userEvent.click(within(switcher()).getByRole('button', { name: 'Close Alpha working' }));
    expect(switcherRows()).toEqual(['Alpha asking, needs you']);
  });

  it('shows No session in the header and offers only the open actions without one', async () => {
    render(<Workbench />);
    await cardsLoaded();
    const header = within(editor()).getByRole('button', { name: 'No session' });
    expect(header.getAttribute('aria-haspopup')).toBe('dialog');
    await userEvent.click(header);
    expect(
      within(switcher())
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Open another session…', 'Open a card…']);
  });

  it('points at the No session header instead of + and keyboard shortcuts without a session', async () => {
    render(<Workbench />);
    await cardsLoaded();
    const empty = within(editor()).getByRole('region', { name: 'No card open' });
    expect(empty.textContent).toContain('Tap No session to add a session or open a card.');
    expect(within(empty).queryByText('+')).toBeNull();
    expect(within(empty).queryByText('Alt+W')).toBeNull();
  });

  it('opens the session picker from the switcher in its place', async () => {
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(within(editor()).getByRole('button', { name: 'No session' }));
    await userEvent.click(
      within(switcher()).getByRole('button', { name: 'Open another session…' }),
    );
    expect(screen.queryByRole('dialog', { name: 'Sessions' })).toBeNull();
    expect(sessionList()).toBeDefined();
  });

  it('opens the card picker from the switcher in its place', async () => {
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(within(editor()).getByRole('button', { name: 'No session' }));
    await userEvent.click(within(switcher()).getByRole('button', { name: 'Open a card…' }));
    expect(screen.queryByRole('dialog', { name: 'Sessions' })).toBeNull();
    expect(picker()).toBeDefined();
  });

  it('keeps the tab strip and no session header on a wide screen', async () => {
    emulateScreenWidth(1200);
    startWithTabs([1, 3], 1);
    render(<Workbench />);
    await cardsLoaded();
    expect(tabNames()).toEqual(['Alpha asking, needs you', 'Alpha working, working']);
    expect(within(editor()).queryByRole('button', { name: 'No session' })).toBeNull();
  });

  it('shows the card first for a card opened from the picker', async () => {
    phonePanesSetting.write(withEntryPane([], 3, 'terminal'));
    startWithTabs([], null);
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Open a card' }));
    await userEvent.click(within(picker()).getByRole('option', { name: /Alpha working/ }));
    expect(rememberedPane(3)).toBe('card');
  });

  it('shows the terminal first for a card opened because it needs you', async () => {
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(
      await within(editor()).findByRole('button', { name: 'Open next that needs you' }),
    );
    expect(rememberedPane(1)).toBe('terminal');
  });

  it('shows the terminal first for a card opened from the dashboard', async () => {
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Dashboard' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Beta asking, needs you' }));
    expect(rememberedPane(2)).toBe('terminal');
  });

  it('shows the terminal first for a session opened from +', async () => {
    client.listSessions.mockResolvedValue([looseWaiting]);
    client.createCardForSession.mockResolvedValue({ card: { id: 8 } });
    render(<Workbench />);
    await screen.findByRole('button', { name: 'Sessions, 3 need you' });
    await userEvent.click(within(editor()).getByRole('button', { name: 'No session' }));
    await userEvent.click(
      within(switcher()).getByRole('button', { name: 'Open another session…' }),
    );
    await userEvent.click(within(sessionList()).getByRole('treeitem', { name: /May I delete/ }));
    await within(editor()).findByText('editing card 8');
    expect(rememberedPane(8)).toBe('terminal');
  });

  it('keeps the pane the user chose for a card when it is opened again because it needs you', async () => {
    phonePanesSetting.write(withPhonePane([], 1, 'card'));
    render(<Workbench />);
    await cardsLoaded();
    await userEvent.click(
      await within(editor()).findByRole('button', { name: 'Open next that needs you' }),
    );
    expect(rememberedPane(1)).toBe('card');
  });

  const openDashboard = () => userEvent.click(screen.getByRole('button', { name: 'Dashboard' }));
  it('shows no usage in the Sessions view on a phone', async () => {
    client.getUsage.mockResolvedValue(phoneUsage);
    startWithTabs([1], 1);
    render(<Workbench />);
    await cardsLoaded();
    await waitFor(() => {
      expect(client.getUsage).toHaveBeenCalled();
    });
    expect(screen.queryByText(/5h 40%/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Claude usage/ })).toBeNull();
  });

  it('shows Claude usage as bars in the Usage widget of the Dashboard on a phone', async () => {
    client.getUsage.mockResolvedValue(phoneUsage);
    render(<Workbench />);
    await cardsLoaded();
    await openDashboard();
    const widget = await screen.findByRole('region', { name: 'Usage' });
    expect(await within(widget).findByRole('meter', { name: '5-hour window' })).toBeDefined();
    expect(within(widget).getByRole('meter', { name: '7-day window' })).toBeDefined();
    expect(within(widget).getByText('40%')).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Claude usage/ })).toBeNull();
  });

  it('marks phone usage older than ten minutes with when it was seen', async () => {
    const observedAt = new Date(Date.now() - 15 * 60_000).toISOString();
    client.getUsage.mockResolvedValue({ ...phoneUsage, observedAt });
    render(<Workbench />);
    await cardsLoaded();
    await openDashboard();
    const widget = await screen.findByRole('region', { name: 'Usage' });
    const note = await within(widget).findByText(`as of ${clockTime(observedAt)}`);
    expect(note.closest('.usage-stale')).not.toBeNull();
  });

  it('says in the Usage widget on a phone that no usage is reported yet', async () => {
    client.getUsage.mockResolvedValue(null);
    render(<Workbench />);
    await cardsLoaded();
    await openDashboard();
    await waitFor(() => {
      expect(client.getUsage).toHaveBeenCalled();
    });
    const widget = screen.getByRole('region', { name: 'Usage' });
    expect(within(widget).getByText(/No usage reported yet/)).toBeDefined();
    expect(screen.queryByRole('button', { name: /^Claude usage/ })).toBeNull();
  });

  it('keeps usage in the status bar alone while the screen is wider than a phone', async () => {
    emulateScreenWidth(1200);
    client.getUsage.mockResolvedValue(phoneUsage);
    render(<Workbench />);
    await cardsLoaded();
    await openDashboard();
    const usage = await screen.findByRole('button', { name: /^Claude usage/ });
    expect(usage.closest('.status-bar')).not.toBeNull();
    expect(screen.getAllByRole('button', { name: /^Claude usage/ })).toHaveLength(1);
  });

  it('remembers no pane while the screen is wider than a phone', async () => {
    emulateScreenWidth(1200);
    render(<Workbench />);
    await userEvent.click(await statusBarNeedsYou());
    expect(phonePanesSetting.read()).toEqual([]);
  });
});
