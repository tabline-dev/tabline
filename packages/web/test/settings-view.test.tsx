import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemTerminalThemeState } from '../src/workbench/use-system-terminal-theme.ts';
import { chooseFolder, emptyListingAt } from './folder-choice.ts';
import { expectSidePanelLook } from './side-panel-look.ts';
import { recordedSystemTheme } from './system-terminal-theme.ts';

const {
  addProject,
  checkSpaceFolder,
  createSpace,
  updateSpace,
  deleteSpace,
  getTelegramStatus,
  listFolders,
  listRecentFolders,
} = vi.hoisted(() => ({
  addProject: vi.fn(),
  listFolders: vi.fn(),
  listRecentFolders: vi.fn(),
  getTelegramStatus: vi.fn(),
  checkSpaceFolder: vi.fn(),
  createSpace: vi.fn(),
  updateSpace: vi.fn(),
  deleteSpace: vi.fn(),
}));
const remoteStatus = {
  configured: false,
  enabled: false,
  relayUrl: null,
  tunnel: 'off',
  lastError: null,
};
interface TourAnswer {
  readonly welcomeDismissed: boolean;
  readonly demo: { readonly spaceId: number; readonly cardId: number } | null;
}
const tourState: { current: TourAnswer } = vi.hoisted(() => ({
  current: { welcomeDismissed: true, demo: null },
}));
const removeTourDemo = vi.hoisted(() => vi.fn());
const systemTerminal: { state: SystemTerminalThemeState } = vi.hoisted(() => ({
  state: { status: 'loading' },
}));

vi.mock('../src/api/client.ts', () => ({
  addProject,
  checkSpaceFolder,
  createSpace,
  updateSpace,
  deleteSpace,
  getTelegramStatus,
  listFolders,
  listRecentFolders,
  getRemoteStatus: () => Promise.resolve(remoteStatus),
  setRemoteEnabled: () => Promise.resolve(remoteStatus),
  getRelayServer: () => new Promise(() => undefined),
  getBoardProxy: () => new Promise(() => undefined),
  getLaunchProfiles: () => new Promise(() => undefined),
  listSshKeys: () => new Promise(() => undefined),
  getTour: () => Promise.resolve(tourState.current),
  removeTourDemo,
}));
vi.mock('../src/api/events.ts', () => ({ onChange: () => () => undefined }));
vi.mock('../src/workbench/use-system-terminal-theme.ts', () => ({
  useSystemTerminalTheme: () => systemTerminal.state,
}));

const { SettingsView } = await import('../src/components/SettingsView.tsx');
const { DeviceAccessContext, fullAccess } = await import('../src/workbench/device-access.ts');
const { defaultPaneLayout } = await import('../src/workbench/pane-layout.ts');
const { settingsHashOf } = await import('../src/workbench/view.ts');

const projects = [
  { id: 1, name: 'alpha', path: '/work/alpha' },
  { id: 2, name: 'beta', path: '/work/beta' },
];

const spaces = [
  { id: 1, name: 'Work', folders: ['/work', '/srv/api'], createdAt: '' },
  { id: 2, name: 'Home', folders: ['/home/me'], createdAt: '' },
];

const group = (name: string) => screen.getByRole('region', { name });
const storedLayout = (): unknown =>
  JSON.parse(localStorage.getItem('tracker.paneLayout') ?? 'null');

const idleNotifications = { enabled: false, onToggle: vi.fn(), unavailableReason: null };
const takeTour = vi.fn();

type Category = Parameters<typeof settingsHashOf>[0];

function openCategory(category: Category) {
  window.history.replaceState(null, '', settingsHashOf(category));
}

const tree = () => screen.getByRole('tree', { name: 'Settings categories' });
const category = (name: string) => within(tree()).getByRole('treeitem', { name });
const search = () => screen.getByRole('searchbox', { name: 'Search settings' });
const sectionTitles = () =>
  screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

describe('SettingsView', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    addProject.mockReset();
    checkSpaceFolder.mockReset();
    checkSpaceFolder.mockImplementation((path: string) =>
      Promise.resolve({ path, exists: !path.includes('fresh') }),
    );
    listFolders.mockReset();
    listFolders.mockImplementation(emptyListingAt);
    listRecentFolders.mockReset();
    listRecentFolders.mockResolvedValue([]);
    for (const mock of [createSpace, updateSpace, deleteSpace]) {
      mock.mockReset();
      mock.mockResolvedValue(undefined);
    }
    systemTerminal.state = { status: 'ready', theme: recordedSystemTheme };
    getTelegramStatus.mockReset();
    getTelegramStatus.mockReturnValue(new Promise(() => undefined));
    tourState.current = { welcomeDismissed: true, demo: null };
    removeTourDemo.mockReset();
    removeTourDemo.mockResolvedValue({ welcomeDismissed: true, demo: null });
    takeTour.mockReset();
  });

  it('finds the guided tour by searching tour and opens the welcome from it', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.type(search(), 'tour');
    expect(screen.getByText('Guided', { exact: false })).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Take the tour' }));
    expect(takeTour).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Remove demo' })).toBeNull();
  });

  it('offers to remove the demo while it exists, after asking', async () => {
    tourState.current = { welcomeDismissed: true, demo: { spaceId: 3, cardId: 9 } };
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Remove demo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(removeTourDemo).toHaveBeenCalledOnce();
  });

  it('hides the Network category and its settings from a device with limited access', () => {
    openCategory('network');
    render(
      <DeviceAccessContext.Provider value={{ ...fullAccess, access: 'limited' }}>
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />
      </DeviceAccessContext.Provider>,
    );
    expect(within(tree()).queryByRole('treeitem', { name: 'Network' })).toBeNull();
    expect(sectionTitles()).toEqual(['Appearance']);
  });

  it('does not find the proxy setting by search on a device with limited access', async () => {
    render(
      <DeviceAccessContext.Provider value={{ ...fullAccess, access: 'limited' }}>
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />
      </DeviceAccessContext.Provider>,
    );
    await userEvent.type(search(), 'proxy');
    expect(screen.queryByRole('heading', { level: 2, name: 'Network' })).toBeNull();
  });

  it('lists the categories in a tree under the Settings title and shows Appearance first', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeDefined();
    expect(
      within(tree())
        .getAllByRole('treeitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Appearance',
      'Notifications',
      'Network',
      'Spaces',
      'Projects',
      'Session states',
      'Layout',
      'Keyboard shortcuts',
    ]);
    expect(category('Appearance').getAttribute('aria-selected')).toBe('true');
    expect(category('Projects').getAttribute('aria-selected')).toBe('false');
    expect(sectionTitles()).toEqual(['Appearance']);
  });

  it('marks the chosen category with the selected look of the shared side panel', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const current = () =>
      within(tree())
        .getAllByRole('treeitem')
        .filter((item) => item.classList.contains('side-panel-item-selected'))
        .map((item) => item.textContent);
    expect(current()).toEqual(['Appearance']);
    for (const item of within(tree()).getAllByRole('treeitem')) {
      expect(item.classList.contains('side-panel-item')).toBe(true);
    }
    await userEvent.click(category('Layout'));
    expect(current()).toEqual(['Layout']);
  });

  it('draws its categories as the shared side panel with a titled header, a filter and side panel rows', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const panel = screen.getByRole('navigation', { name: 'Settings' });
    expectSidePanelLook(panel, 'Settings');
    expect(within(panel).getAllByRole('searchbox')).toHaveLength(1);
  });

  it('shows the category the address names', () => {
    openCategory('projects');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    expect(category('Projects').getAttribute('aria-selected')).toBe('true');
    expect(sectionTitles()).toEqual(['Projects']);
  });

  it('writes the category it opens on into the address without a new history entry', () => {
    window.history.replaceState(null, '', '#settings');
    const historyLength = window.history.length;
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    expect(window.location.hash).toBe('#settings/appearance');
    expect(window.history.length).toBe(historyLength);
  });

  it('shows a chosen category and keeps it in the address', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.click(category('Layout'));
    expect(sectionTitles()).toEqual(['Layout']);
    expect(category('Layout').getAttribute('aria-selected')).toBe('true');
    expect(window.location.hash).toBe('#settings/layout');
  });

  it('follows the address when a link names another category', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    act(() => {
      window.history.replaceState(null, '', '#settings/shortcuts');
      window.dispatchEvent(new HashChangeEvent('hashchange', { newURL: window.location.href }));
    });
    expect(sectionTitles()).toEqual(['Keyboard shortcuts']);
  });

  it('moves through the categories with the arrow keys, Home and End', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    expect(category('Appearance').tabIndex).toBe(0);
    expect(category('Spaces').tabIndex).toBe(-1);
    category('Appearance').focus();
    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(category('Appearance'));
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(category('Notifications'));
    expect(sectionTitles()).toEqual(['Notifications']);
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toBe(category('Keyboard shortcuts'));
    await userEvent.keyboard('{ArrowUp}');
    expect(sectionTitles()).toEqual(['Layout']);
    await userEvent.keyboard('{Home}');
    expect(document.activeElement).toBe(category('Appearance'));
    expect(window.location.hash).toBe('#settings/appearance');
  });

  it('puts the search at the top of the sidebar, above the categories', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const sidebar = screen.getByRole('navigation', { name: 'Settings' });
    expect(within(sidebar).getByRole('searchbox', { name: 'Search settings' })).toBe(search());
    expect(search().compareDocumentPosition(tree()) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('draws an icon before every category without adding it to the category name', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    for (const item of within(tree()).getAllByRole('treeitem')) {
      const icon = item.querySelector('svg');
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
      expect(item.firstElementChild).toBe(icon);
    }
    expect(within(tree()).getByRole('treeitem', { name: 'Appearance' })).toBeDefined();
  });

  it('finds the settings of a category by words of its description, marking them there', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.type(search(), 'dictate');
    expect(sectionTitles()).toEqual(['Appearance']);
    expect(
      [...group('Appearance').querySelectorAll('mark')].map((mark) => mark.textContent),
    ).toContain('dictate');
  });

  it('titles the page with the chosen category and describes it under the title', () => {
    openCategory('layout');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const layout = group('Layout');
    const description = within(layout).getByText('Arrange the card, notes and terminal panes.');
    expect(layout.getAttribute('aria-describedby')).toBe(description.id);
    expect(
      within(layout).getByRole('heading', { level: 2, name: 'Layout' }).nextElementSibling,
    ).toBe(description);
  });

  it('offers the themes as preview cards in one radio group and marks the chosen one', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const theme = within(group('Appearance')).getByRole('radiogroup', { name: 'Theme' });
    expect(
      within(theme)
        .getAllByRole('radio')
        .map((radio) => radio.closest('.choice-card')?.textContent),
    ).toEqual(['System', 'Light', 'Dark']);
    for (const preview of theme.querySelectorAll('.choice-card-frame')) {
      expect(preview.getAttribute('aria-hidden')).toBe('true');
    }
    await userEvent.click(within(theme).getByText('Light'));
    expect(localStorage.getItem('tracker.theme')).toBe('light');
    expect(within(theme).getByRole<HTMLInputElement>('radio', { name: 'Light' }).checked).toBe(
      true,
    );
  });

  it('describes each setting under its label in the order of its category', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const appearance = group('Appearance');
    expect(
      [...appearance.querySelectorAll('.setting-label')].map((label) => label.textContent),
    ).toEqual([
      'Theme',
      'Text size',
      'Terminal colors',
      'Terminal scroll speed',
      'Dictation language',
      'Guided tour',
    ]);
    expect(within(appearance).getByText('Size of the text across the board.')).toBeDefined();
  });

  it('finds settings across categories and shows them under their category', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.type(search(), 'notification');
    expect(sectionTitles()).toEqual(['Notifications', 'Session states']);
    expect(
      within(group('Notifications')).getByRole('switch', { name: 'Desktop notifications' }),
    ).toBeDefined();
    expect(
      [...group('Notifications').querySelectorAll('mark')].map((mark) => mark.textContent),
    ).toContain('notification');
  });

  it('finds the proxy setting by the word proxy', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.type(search(), 'proxy');
    expect(sectionTitles()).toEqual(['Network']);
    expect(within(group('Network')).getByText('Proxy', { selector: 'mark' })).toBeDefined();
  });

  it.each(['profile', 'alias', 'launch', 'wrapper'])(
    'finds the launch profiles setting by the word %s',
    async (word) => {
      render(
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      await userEvent.type(search(), word);
      expect(sectionTitles()).toContain('Network');
      expect(group('Network').textContent).toContain('Launch profiles');
    },
  );

  it('narrows a category to the settings that match', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.type(search(), 'scroll');
    expect(sectionTitles()).toEqual(['Appearance']);
    expect(
      [...group('Appearance').querySelectorAll('.setting-label')].map((label) => label.textContent),
    ).toEqual(['Terminal scroll speed']);
  });

  it('says when no setting matches', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.type(search(), 'zebra');
    expect(screen.queryAllByRole('heading', { level: 2 })).toEqual([]);
    expect(screen.getByText('No settings match “zebra”.')).toBeDefined();
  });

  it('clears the search with Escape and shows the chosen category again', async () => {
    openCategory('layout');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.type(search(), 'theme');
    expect(sectionTitles()).toEqual(['Appearance']);
    await userEvent.keyboard('{Escape}');
    expect(search()).toHaveProperty('value', '');
    expect(sectionTitles()).toEqual(['Layout']);
  });

  it('leaves the search for the category chosen in the tree', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.type(search(), 'theme');
    await userEvent.click(category('Projects'));
    expect(search()).toHaveProperty('value', '');
    expect(sectionTitles()).toEqual(['Projects']);
  });

  it('explains each session state next to its indicator', () => {
    openCategory('states');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const terms = within(group('Session states')).getAllByRole('term');
    expect(terms.map((term) => term.textContent)).toEqual([
      'Asking',
      'Working',
      'Paused',
      'Ready',
      'Idle',
      'Ended',
    ]);
    const asking = terms[0];
    expect(asking?.querySelector('.indicator-asking')).not.toBeNull();
    expect(asking?.nextElementSibling?.textContent).toMatch(/needs your answer/);
    expect(terms[3]?.querySelector('.indicator-ready')).not.toBeNull();
    expect(terms[3]?.nextElementSibling?.textContent).toMatch(/turn is done/);
    expect(terms[4]?.nextElementSibling?.textContent).toMatch(/idle after a finished turn/);
  });

  it('follows the system theme and medium text size by default', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const theme = within(group('Appearance')).getByRole('radiogroup', { name: 'Theme' });
    const size = within(group('Appearance')).getByRole('radiogroup', { name: 'Text size' });
    expect(within(theme).getByRole<HTMLInputElement>('radio', { name: 'System' }).checked).toBe(
      true,
    );
    expect(within(size).getByRole<HTMLInputElement>('radio', { name: 'Medium' }).checked).toBe(
      true,
    );
  });

  it('remembers the chosen theme and text size', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Large' }));
    expect(localStorage.getItem('tracker.theme')).toBe('dark');
    expect(localStorage.getItem('tracker.textSize')).toBe('large');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Dark' }).checked).toBe(true);
  });

  it('shows the stored theme and text size', () => {
    localStorage.setItem('tracker.theme', 'light');
    localStorage.setItem('tracker.textSize', 'small');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Light' }).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Small' }).checked).toBe(true);
  });

  it('uses the system terminal colours by default when a GNOME Terminal profile is found', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const colors = within(group('Appearance')).getByRole('radiogroup', {
      name: 'Terminal colors',
    });
    const system = within(colors).getByRole<HTMLInputElement>('radio', {
      name: 'System terminal',
    });
    expect(system.checked).toBe(true);
    expect(system.disabled).toBe(false);
  });

  it('remembers the Tracker terminal colours', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Tracker' }));
    expect(localStorage.getItem('tracker.terminalTheme')).toBe('tracker');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Tracker' }).checked).toBe(true);
  });

  it('disables the system terminal colours and says why when no profile is found', () => {
    systemTerminal.state = { status: 'ready', theme: { source: 'none' } };
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const system = screen.getByRole<HTMLInputElement>('radio', { name: 'System terminal' });
    expect(system.disabled).toBe(true);
    expect(system.checked).toBe(false);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Tracker' }).checked).toBe(true);
    expect(within(group('Appearance')).getByText('No GNOME Terminal profile found')).toBeDefined();
  });

  it('says the system terminal could not be read, without claiming there is no profile', () => {
    systemTerminal.state = { status: 'failed' };
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const appearance = within(group('Appearance'));
    expect(
      appearance.getByText('Could not read the system terminal profile. Trying again…'),
    ).toBeDefined();
    expect(appearance.queryByText('No GNOME Terminal profile found')).toBeNull();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'System terminal' }).disabled).toBe(
      false,
    );
  });

  it('scrolls the terminal at normal speed by default and remembers the chosen speed', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const speed = within(group('Appearance')).getByRole('radiogroup', {
      name: 'Terminal scroll speed',
    });
    const radio = (name: string) => within(speed).getByRole<HTMLInputElement>('radio', { name });
    expect(['Slow', 'Normal', 'Fast'].map((name) => radio(name).checked)).toEqual([
      false,
      true,
      false,
    ]);
    await userEvent.click(radio('Fast'));
    expect(localStorage.getItem('tracker.scrollSpeed')).toBe('fast');
    expect(radio('Fast').checked).toBe(true);
  });

  it('dictates in the browser language by default and remembers the chosen language', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const language = within(group('Appearance')).getByRole('radiogroup', {
      name: 'Dictation language',
    });
    const radio = (name: string) => within(language).getByRole<HTMLInputElement>('radio', { name });
    expect(
      within(language)
        .getAllByRole('radio')
        .map((option) => option.closest('.choice-card')?.querySelector('.choice-card-name')),
    ).toEqual(
      ['Same as the browser', 'Русский', 'English'].map((name) =>
        within(language).getByText(name, { selector: '.choice-card-name' }),
      ),
    );
    expect(radio('Same as the browser').checked).toBe(true);
    expect(radio('Русский').closest('.choice-card')?.getAttribute('lang')).toBe('ru-RU');
    await userEvent.click(radio('Русский'));
    expect(localStorage.getItem('tracker.dictationLanguage')).toBe('ru-RU');
    expect(radio('Русский').checked).toBe(true);
  });

  it('draws every choice between options as preview cards in its own radio group', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const appearance = group('Appearance');
    for (const name of [
      'Theme',
      'Text size',
      'Terminal colors',
      'Terminal scroll speed',
      'Dictation language',
    ]) {
      const choice = within(appearance).getByRole('radiogroup', { name });
      const radios = within(choice).getAllByRole('radio');
      expect(radios.length).toBeGreaterThan(1);
      for (const radio of radios) {
        const card = radio.closest('.choice-card');
        expect(card?.querySelector('.choice-card-frame')?.getAttribute('aria-hidden')).toBe('true');
        expect(card?.querySelector('.choice-card-frame')?.childElementCount).toBeGreaterThan(0);
      }
    }
    expect(within(appearance).queryByRole('combobox')).toBeNull();
  });

  it('shows each text size as Aa at that size', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const size = within(group('Appearance')).getByRole('radiogroup', { name: 'Text size' });
    const samples = [...size.querySelectorAll<HTMLElement>('.text-size-sample')];
    expect(samples.map((sample) => sample.textContent)).toEqual(['Aa', 'Aa', 'Aa']);
    const pixels = samples.map((sample) => Number.parseFloat(sample.style.fontSize));
    expect(pixels[0]).toBeLessThan(pixels[1] ?? 0);
    expect(pixels[1]).toBeLessThan(pixels[2] ?? 0);
  });

  it('paints the system terminal card in the colours of the GNOME Terminal profile', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const colors = within(group('Appearance')).getByRole('radiogroup', {
      name: 'Terminal colors',
    });
    const system = within(colors)
      .getByRole('radio', { name: 'System terminal' })
      .closest('.choice-card')
      ?.querySelector<HTMLElement>('.terminal-preview');
    expect(system?.style.getPropertyValue('--preview-terminal-background')).toBe('#300a24');
  });

  it('changes a choice with the arrow keys like any radio group', async () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const speed = within(group('Appearance')).getByRole('radiogroup', {
      name: 'Terminal scroll speed',
    });
    within(speed).getByRole('radio', { name: 'Normal' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(localStorage.getItem('tracker.scrollSpeed')).toBe('fast');
    expect(within(speed).getByRole<HTMLInputElement>('radio', { name: 'Fast' }).checked).toBe(true);
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(localStorage.getItem('tracker.scrollSpeed')).toBe('slow');
  });

  it('says where the dictated audio goes', () => {
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    expect(
      within(group('Appearance')).getByText(
        'Chrome and Edge send the audio to their speech service; Safari may recognise on the device.',
      ),
    ).toBeDefined();
  });

  it('disables the notifications toggle and says why when they are unavailable', () => {
    openCategory('notifications');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={{ enabled: false, onToggle: vi.fn(), unavailableReason: 'Blocked' }}
        onTakeTour={takeTour}
      />,
    );
    const toggle = within(group('Notifications')).getByRole<HTMLInputElement>('switch', {
      name: 'Desktop notifications',
    });
    expect(toggle.disabled).toBe(true);
    expect(within(group('Notifications')).getByText('Blocked')).toBeDefined();
  });

  it('toggles desktop notifications when they are available', async () => {
    const onToggle = vi.fn();
    openCategory('notifications');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={{ enabled: true, onToggle, unavailableReason: null }}
        onTakeTour={takeTour}
      />,
    );
    const toggle = screen.getByRole<HTMLInputElement>('switch', {
      name: 'Desktop notifications',
    });
    expect(toggle.checked).toBe(true);
    await userEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('describes the notifications switch and toggles it from a click on its description', async () => {
    const onToggle = vi.fn();
    openCategory('notifications');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={{ enabled: false, onToggle, unavailableReason: null }}
        onTakeTour={takeTour}
      />,
    );
    const toggle = within(group('Notifications')).getByRole('switch', {
      name: 'Desktop notifications',
    });
    const description = within(group('Notifications')).getByText(
      'Show a desktop notification when a session needs you.',
    );
    expect(toggle.getAttribute('aria-describedby')).toBe(description.id);
    await userEvent.click(description);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('lists the projects with their paths', () => {
    openCategory('projects');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const rows = within(group('Projects')).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(['alpha/work/alpha', 'beta/work/beta']);
  });

  it('adds a project by its path', async () => {
    addProject.mockResolvedValue({ id: 3, name: 'gamma', path: '/work/gamma' });
    openCategory('projects');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.click(within(group('Projects')).getByRole('button', { name: 'Add project' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Project path' }), '/work/gamma');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(addProject).toHaveBeenCalledWith('/work/gamma');
    expect(await within(group('Projects')).findByRole('button', { name: 'Add project' })).toBe(
      document.activeElement,
    );
  });

  it('resets the pane layout to the default', async () => {
    localStorage.setItem(
      'tracker.paneLayout',
      JSON.stringify({
        tree: {
          direction: 'column',
          firstPercent: 70,
          first: 'terminal',
          second: { direction: 'row', firstPercent: 50, first: 'card', second: 'notes' },
        },
        maximized: 'card',
      }),
    );
    openCategory('layout');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reset pane layout' }));
    expect(storedLayout()).toEqual(defaultPaneLayout);
    expect(within(group('Layout')).getByRole('status').textContent).toBe('Pane layout reset.');
  });

  it('lists the keyboard shortcuts', () => {
    openCategory('shortcuts');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    expect(within(group('Keyboard shortcuts')).getByText('Ctrl+K')).toBeDefined();
    expect(within(group('Keyboard shortcuts')).getByText('Close tab')).toBeDefined();
  });

  it('announces every reset of the pane layout anew', async () => {
    openCategory('layout');
    render(
      <SettingsView
        projects={projects}
        spaces={spaces}
        notifications={idleNotifications}
        onTakeTour={takeTour}
      />,
    );
    const reset = screen.getByRole('button', { name: 'Reset pane layout' });
    await userEvent.click(reset);
    const firstMessage = within(group('Layout')).getByText('Pane layout reset.');
    await userEvent.click(reset);
    const secondMessage = within(group('Layout')).getByText('Pane layout reset.');
    expect(secondMessage).not.toBe(firstMessage);
  });

  describe('Spaces', () => {
    beforeEach(() => {
      openCategory('spaces');
    });

    const entryOf = (name: string) =>
      within(group('Spaces'))
        .getAllByRole('listitem')
        .find((item) => item.querySelector('h3')?.textContent === name) as HTMLElement;

    it('lists every space with its folders', () => {
      render(
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      const folders = within(group('Spaces')).getByRole('list', { name: 'Folders of Work' });
      expect(
        within(folders)
          .getAllByRole('listitem')
          .map((item) => item.firstChild?.textContent),
      ).toEqual(['/work', '/srv/api']);
    });

    it('creates a space from a name and its folders', async () => {
      render(
        <SettingsView
          projects={projects}
          spaces={[]}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      expect(within(group('Spaces')).getByText('No spaces yet.')).toBeDefined();
      await userEvent.click(within(group('Spaces')).getByRole('button', { name: 'New space' }));
      const form = within(group('Spaces')).getByRole('form', { name: 'New space' });
      await userEvent.type(within(form).getByRole('textbox', { name: 'Name' }), 'Work');
      await chooseFolder(within(form).getByRole('button', { name: /^Folder 1:/ }), '~/code');
      await userEvent.click(within(form).getByRole('button', { name: 'Add another folder' }));
      await chooseFolder(within(form).getByRole('button', { name: /^Folder 2:/ }), '/srv');
      await userEvent.click(within(form).getByRole('button', { name: 'Create space' }));
      expect(createSpace).toHaveBeenCalledWith('Work', ['~/code', '/srv']);
      expect(
        await within(group('Spaces')).findByRole('button', { name: 'New space' }),
      ).toBeDefined();
    });

    it('asks for a name and a folder before creating a space', async () => {
      render(
        <SettingsView
          projects={projects}
          spaces={[]}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      await userEvent.click(within(group('Spaces')).getByRole('button', { name: 'New space' }));
      const form = within(group('Spaces')).getByRole('form', { name: 'New space' });
      await userEvent.click(within(form).getByRole('button', { name: 'Create space' }));
      expect(within(form).getByRole('alert').textContent).toBe('Name the space.');
      await userEvent.type(within(form).getByRole('textbox', { name: 'Name' }), 'Work');
      await userEvent.click(within(form).getByRole('button', { name: 'Create space' }));
      expect(within(form).getByRole('alert').textContent).toBe('Add at least one folder.');
      expect(createSpace).not.toHaveBeenCalled();
    });

    it('shows why the board refused a folder', async () => {
      createSpace.mockRejectedValue(new Error('/nowhere does not exist'));
      render(
        <SettingsView
          projects={projects}
          spaces={[]}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      await userEvent.click(within(group('Spaces')).getByRole('button', { name: 'New space' }));
      const form = within(group('Spaces')).getByRole('form', { name: 'New space' });
      await userEvent.type(within(form).getByRole('textbox', { name: 'Name' }), 'Work');
      await chooseFolder(within(form).getByRole('button', { name: /^Folder 1:/ }), '/nowhere');
      await userEvent.click(within(form).getByRole('button', { name: 'Create space' }));
      expect((await within(form).findByRole('alert')).textContent).toBe('/nowhere does not exist');
    });

    it('notes under a typed folder that does not exist yet that it will be created', async () => {
      render(
        <SettingsView
          projects={projects}
          spaces={[]}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      await userEvent.click(within(group('Spaces')).getByRole('button', { name: 'New space' }));
      const form = within(group('Spaces')).getByRole('form', { name: 'New space' });
      await chooseFolder(within(form).getByRole('button', { name: /^Folder 1:/ }), '/srv');
      await userEvent.click(within(form).getByRole('button', { name: 'Add another folder' }));
      await chooseFolder(within(form).getByRole('button', { name: /^Folder 2:/ }), '~/fresh');
      expect(await within(form).findByText('Will be created')).toBeDefined();
      expect(within(form).getAllByText('Will be created')).toHaveLength(1);
      expect(checkSpaceFolder).toHaveBeenCalledWith('/srv');
      expect(checkSpaceFolder).toHaveBeenCalledWith('~/fresh');
    });

    it('notes that a folder added to a space will be created', async () => {
      render(
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      const work = entryOf('Work');
      const field = () => within(work).getByRole('button', { name: /^Add a folder to Work:/ });
      await chooseFolder(field(), '/opt');
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(within(work).queryByText('Will be created')).toBeNull();
      await chooseFolder(field(), '/opt/fresh');
      expect(await within(work).findByText('Will be created')).toBeDefined();
    });

    it('renames a space', async () => {
      render(
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      const work = entryOf('Work');
      await userEvent.click(within(work).getByRole('button', { name: 'Edit name of space Work' }));
      const field = within(work).getByRole('textbox', { name: 'name of space Work' });
      await userEvent.clear(field);
      await userEvent.type(field, 'Job{Enter}');
      expect(updateSpace).toHaveBeenCalledWith(1, { name: 'Job' });
    });

    it('adds a chosen folder to a space and removes one', async () => {
      render(
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      const work = entryOf('Work');
      await chooseFolder(
        within(work).getByRole('button', { name: 'Add a folder to Work: none chosen' }),
        '/opt',
      );
      await userEvent.click(within(work).getByRole('button', { name: 'Add folder' }));
      expect(updateSpace).toHaveBeenCalledWith(1, { folders: ['/work', '/srv/api', '/opt'] });
      await userEvent.click(within(work).getByRole('button', { name: 'Remove /work from Work' }));
      expect(updateSpace).toHaveBeenLastCalledWith(1, { folders: ['/srv/api'] });
    });

    it('offers recent folders that are not in the space yet when adding one', async () => {
      listRecentFolders.mockResolvedValue(['/srv/api', '/opt', '/work']);
      render(
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      const work = entryOf('Work');
      await userEvent.click(
        within(work).getByRole('button', { name: 'Add a folder to Work: none chosen' }),
      );
      const picker = await screen.findByRole('dialog', { name: 'Choose a folder' });
      const recent = await within(picker).findByRole('group', { name: 'Recent folders' });
      expect(
        within(recent)
          .getAllByRole('option')
          .map((row) => row.textContent),
      ).toEqual(['/opt']);
    });

    it('keeps the only folder of a space', () => {
      render(
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      const remove = within(entryOf('Home')).getByRole<HTMLButtonElement>('button', {
        name: 'Remove /home/me from Home',
      });
      expect(remove.disabled).toBe(true);
    });

    it('deletes a space once confirmed, saying its cards and sessions stay', async () => {
      render(
        <SettingsView
          projects={projects}
          spaces={spaces}
          notifications={idleNotifications}
          onTakeTour={takeTour}
        />,
      );
      const home = entryOf('Home');
      await userEvent.click(within(home).getByRole('button', { name: 'Delete space' }));
      expect(within(home).getByText('Delete Home? Its cards and sessions stay.')).toBeDefined();
      expect(deleteSpace).not.toHaveBeenCalled();
      await userEvent.click(within(home).getByRole('button', { name: 'Delete' }));
      expect(deleteSpace).toHaveBeenCalledWith(2);
    });
  });
});
