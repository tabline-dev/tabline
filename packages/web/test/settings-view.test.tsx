import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SystemTerminalThemeState } from '../src/workbench/use-system-terminal-theme.ts';
import { recordedSystemTheme } from './system-terminal-theme.ts';

const { addProject } = vi.hoisted(() => ({ addProject: vi.fn() }));
const systemTerminal: { state: SystemTerminalThemeState } = vi.hoisted(() => ({
  state: { status: 'loading' },
}));

vi.mock('../src/api/client.ts', () => ({ addProject }));
vi.mock('../src/workbench/use-system-terminal-theme.ts', () => ({
  useSystemTerminalTheme: () => systemTerminal.state,
}));

const { SettingsView } = await import('../src/components/SettingsView.tsx');
const { defaultPaneLayout } = await import('../src/workbench/pane-layout.ts');

const projects = [
  { id: 1, name: 'alpha', path: '/work/alpha' },
  { id: 2, name: 'beta', path: '/work/beta' },
];

const group = (name: string) => screen.getByRole('region', { name });
const storedLayout = (): unknown =>
  JSON.parse(localStorage.getItem('tracker.paneLayout') ?? 'null');

const idleNotifications = { enabled: false, onToggle: vi.fn(), unavailableReason: null };

describe('SettingsView', () => {
  beforeEach(() => {
    localStorage.clear();
    addProject.mockReset();
    systemTerminal.state = { status: 'ready', theme: recordedSystemTheme };
  });

  it('shows its groups in order under one heading', () => {
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeDefined();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual([
      'Appearance',
      'Notifications',
      'Projects',
      'Session states',
      'Layout',
      'Keyboard shortcuts',
    ]);
  });

  it('explains each session state next to its indicator', () => {
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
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
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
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
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Large' }));
    expect(localStorage.getItem('tracker.theme')).toBe('dark');
    expect(localStorage.getItem('tracker.textSize')).toBe('large');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Dark' }).checked).toBe(true);
  });

  it('shows the stored theme and text size', () => {
    localStorage.setItem('tracker.theme', 'light');
    localStorage.setItem('tracker.textSize', 'small');
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Light' }).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Small' }).checked).toBe(true);
  });

  it('uses the system terminal colours by default when a GNOME Terminal profile is found', () => {
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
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
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Tracker' }));
    expect(localStorage.getItem('tracker.terminalTheme')).toBe('tracker');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Tracker' }).checked).toBe(true);
  });

  it('disables the system terminal colours and says why when no profile is found', () => {
    systemTerminal.state = { status: 'ready', theme: { source: 'none' } };
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
    const system = screen.getByRole<HTMLInputElement>('radio', { name: 'System terminal' });
    expect(system.disabled).toBe(true);
    expect(system.checked).toBe(false);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Tracker' }).checked).toBe(true);
    expect(within(group('Appearance')).getByText('No GNOME Terminal profile found')).toBeDefined();
  });

  it('says the system terminal could not be read, without claiming there is no profile', () => {
    systemTerminal.state = { status: 'failed' };
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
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
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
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

  it('disables the notifications toggle and says why when they are unavailable', () => {
    render(
      <SettingsView
        projects={projects}
        notifications={{ enabled: false, onToggle: vi.fn(), unavailableReason: 'Blocked' }}
      />,
    );
    const toggle = within(group('Notifications')).getByRole<HTMLInputElement>('checkbox', {
      name: 'Desktop notifications',
    });
    expect(toggle.disabled).toBe(true);
    expect(within(group('Notifications')).getByText('Blocked')).toBeDefined();
  });

  it('toggles desktop notifications when they are available', async () => {
    const onToggle = vi.fn();
    render(
      <SettingsView
        projects={projects}
        notifications={{ enabled: true, onToggle, unavailableReason: null }}
      />,
    );
    const toggle = screen.getByRole<HTMLInputElement>('checkbox', {
      name: 'Desktop notifications',
    });
    expect(toggle.checked).toBe(true);
    await userEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('lists the projects with their paths', () => {
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
    const rows = within(group('Projects')).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(['alpha/work/alpha', 'beta/work/beta']);
  });

  it('adds a project by its path', async () => {
    addProject.mockResolvedValue({ id: 3, name: 'gamma', path: '/work/gamma' });
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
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
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reset pane layout' }));
    expect(storedLayout()).toEqual(defaultPaneLayout);
    expect(within(group('Layout')).getByRole('status').textContent).toBe('Pane layout reset.');
  });

  it('lists the keyboard shortcuts', () => {
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
    expect(within(group('Keyboard shortcuts')).getByText('Ctrl+K')).toBeDefined();
    expect(within(group('Keyboard shortcuts')).getByText('Close tab')).toBeDefined();
  });

  it('announces every reset of the pane layout anew', async () => {
    render(<SettingsView projects={projects} notifications={idleNotifications} />);
    const reset = screen.getByRole('button', { name: 'Reset pane layout' });
    await userEvent.click(reset);
    const firstMessage = within(group('Layout')).getByText('Pane layout reset.');
    await userEvent.click(reset);
    const secondMessage = within(group('Layout')).getByText('Pane layout reset.');
    expect(secondMessage).not.toBe(firstMessage);
  });
});
