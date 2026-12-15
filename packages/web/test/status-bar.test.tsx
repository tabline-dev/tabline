import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReleaseView, Space, UsageSnapshot } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Live } from '../src/api/use-live.ts';
import type { NotificationsControl } from '../src/components/StatusBar.tsx';
import { chooseFolder, emptyListingAt } from './folder-choice.ts';
import { emulateScreenWidth } from './screen-width.ts';

const { addProject, checkSpaceFolder, createSpace, listFolders, listRecentFolders } = vi.hoisted(
  () => ({
    addProject: vi.fn(),
    checkSpaceFolder: vi.fn((path: string) => Promise.resolve({ path, exists: true })),
    createSpace: vi.fn(),
    listFolders: vi.fn(),
    listRecentFolders: vi.fn(() => Promise.resolve([])),
  }),
);

vi.mock('../src/api/client.ts', () => ({
  addProject,
  checkSpaceFolder,
  createSpace,
  listFolders,
  listRecentFolders,
}));

const { StatusBar } = await import('../src/components/StatusBar.tsx');
const { clockTime } = await import('../src/time.ts');
const { SpaceMenu } = await import('../src/components/SpaceMenu.tsx');
const { AddProjectForm } = await import('../src/components/AddProjectForm.tsx');

const spaces: Space[] = [
  { id: 1, name: 'alpha', folders: ['/a'], createdAt: '' },
  { id: 2, name: 'beta', folders: ['/b'], createdAt: '' },
];

const connected: Live<unknown> = { status: 'ready', value: null };

const notificationsOff: NotificationsControl = {
  enabled: false,
  unavailableReason: null,
  onToggle: vi.fn(),
};

function renderStatusBar(
  overrides: Partial<{
    waitingCount: number;
    workingCount: number;
    onOpenWaiting: () => void;
    onOpenPicker: () => void;
    connection: Live<unknown>;
    notifications: NotificationsControl;
    pausedCount: number;
    usage: UsageSnapshot | null;
    release: ReleaseView | null;
  }> = {},
) {
  return render(
    <StatusBar
      waitingCount={overrides.waitingCount ?? 0}
      workingCount={overrides.workingCount ?? 0}
      pausedCount={overrides.pausedCount ?? 0}
      usage={overrides.usage ?? null}
      onOpenWaiting={overrides.onOpenWaiting ?? vi.fn()}
      onOpenPicker={overrides.onOpenPicker ?? vi.fn()}
      connection={overrides.connection ?? connected}
      spaces={spaces}
      spaceId={null}
      onSpaceChange={vi.fn()}
      notifications={overrides.notifications ?? notificationsOff}
      release={overrides.release ?? null}
    />,
  );
}

function usageSeen(minutesAgo: number): UsageSnapshot {
  return {
    fiveHour: { usedPercent: 23, resetsAt: '2026-12-03T15:00:00.000Z' },
    sevenDay: { usedPercent: 41.6, resetsAt: '2026-12-08T09:00:00.000Z' },
    observedAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  };
}

describe('StatusBar usage and pauses', () => {
  it('shows both usage windows with their reset times in its name', () => {
    renderStatusBar({ usage: usageSeen(1) });
    const usage = screen.getByText('5h 23% · 7d 41%');
    const button = screen.getByRole('button', { name: /^Claude usage:\s*5h 23% · 7d 41%/ });
    expect(button.textContent).toContain(
      `5-hour window resets at ${clockTime('2026-12-03T15:00:00.000Z')}`,
    );
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(usage.closest('.usage-stale')).toBeNull();
  });

  it('opens the usage bars in a popover and closes it on a second click', async () => {
    renderStatusBar({ usage: usageSeen(1) });
    const button = screen.getByRole('button', { name: /^Claude usage/ });
    await userEvent.click(button);
    const popover = screen.getByRole('dialog', { name: 'Claude usage' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(within(popover).getByRole('meter', { name: '5-hour window' })).toBeDefined();
    expect(within(popover).getByRole('meter', { name: '7-day window' })).toBeDefined();
    expect(
      within(popover).getByText(`resets at ${clockTime('2026-12-03T15:00:00.000Z')}`),
    ).toBeDefined();
    await userEvent.click(button);
    expect(screen.queryByRole('dialog', { name: 'Claude usage' })).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes the usage popover on Escape and gives focus back to its button', async () => {
    renderStatusBar({ usage: usageSeen(1) });
    const button = screen.getByRole('button', { name: /^Claude usage/ });
    await userEvent.click(button);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Claude usage' })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it('closes the usage popover on a click outside it', async () => {
    renderStatusBar({ usage: usageSeen(1) });
    await userEvent.click(screen.getByRole('button', { name: /^Claude usage/ }));
    await userEvent.click(screen.getByText('0 working'));
    expect(screen.queryByRole('dialog', { name: 'Claude usage' })).toBeNull();
  });

  it('closes the usage popover when focus leaves the page', async () => {
    renderStatusBar({ usage: usageSeen(1) });
    await userEvent.click(screen.getByRole('button', { name: /^Claude usage/ }));
    fireEvent.blur(screen.getByRole('dialog', { name: 'Claude usage' }), { relatedTarget: null });
    expect(screen.queryByRole('dialog', { name: 'Claude usage' })).toBeNull();
  });

  it('keeps the usage popover open on a click inside it', async () => {
    renderStatusBar({ usage: usageSeen(1) });
    await userEvent.click(screen.getByRole('button', { name: /^Claude usage/ }));
    await userEvent.click(screen.getByRole('meter', { name: '7-day window' }));
    expect(screen.getByRole('dialog', { name: 'Claude usage' })).toBeDefined();
  });

  it('shows usage older than ten minutes muted with when it was seen', () => {
    const usage = usageSeen(15);
    renderStatusBar({ usage });
    const text = screen.getByText(`5h 23% · 7d 41% · as of ${clockTime(usage.observedAt)}`);
    expect(text.closest('.usage-stale')).not.toBeNull();
  });

  it('shows no usage until a status line reports it', () => {
    const { container } = renderStatusBar();
    expect(container.querySelector('.status-usage')).toBeNull();
  });

  it('counts paused sessions with the pause icon only when there are some', () => {
    const { rerender } = renderStatusBar({ pausedCount: 0 });
    expect(screen.queryByText(/paused/)).toBeNull();
    rerender(
      <StatusBar
        waitingCount={0}
        workingCount={0}
        pausedCount={2}
        usage={null}
        onOpenWaiting={vi.fn()}
        onOpenPicker={vi.fn()}
        connection={connected}
        spaces={spaces}
        spaceId={null}
        onSpaceChange={vi.fn()}
        notifications={notificationsOff}
        release={null}
      />,
    );
    expect(screen.getByText('2 paused').querySelector('.indicator-paused')).not.toBeNull();
  });
});

describe('StatusBar release', () => {
  it('offers a newer release and copies the command that installs it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderStatusBar({
      release: { current: '0.1.0', available: '0.2.0', updateCommand: 'trk update' },
    });
    const offer = screen.getByRole('button', { name: /Tabline 0\.2\.0 is out/ });
    expect(offer.textContent).toBe('Update to 0.2.0');
    await userEvent.click(offer);
    expect(writeText).toHaveBeenCalledWith('trk update');
    await waitFor(() => {
      expect(offer.textContent).toBe('Copied: trk update');
    });
  });

  it('offers nothing while the installed release is the latest', () => {
    renderStatusBar({ release: { current: '0.2.0', available: null, updateCommand: null } });
    expect(screen.queryByRole('button', { name: /is out/ })).toBeNull();
  });
});

describe('StatusBar', () => {
  it('opens the first card that needs you from the waiting count', async () => {
    const onOpenWaiting = vi.fn();
    renderStatusBar({ waitingCount: 2, onOpenWaiting });
    await userEvent.click(screen.getByRole('button', { name: '2 need you' }));
    expect(onOpenWaiting).toHaveBeenCalledOnce();
  });

  it('hides the waiting count when no session needs you', () => {
    renderStatusBar({ waitingCount: 0, workingCount: 1 });
    expect(screen.queryByRole('button', { name: /need you/ })).toBeNull();
  });

  it('shows the session indicators beside the counts', () => {
    renderStatusBar({ waitingCount: 2, workingCount: 3 });
    const waiting = screen.getByRole('button', { name: '2 need you' });
    expect(waiting.querySelector('.indicator-asking')).not.toBeNull();
    expect(screen.getByText('3 working').querySelector('.indicator-spinner')).not.toBeNull();
  });

  it('keeps the working indicator still while nothing works', () => {
    renderStatusBar({ workingCount: 0 });
    const item = screen.getByText('0 working');
    expect(item.querySelector('.indicator-spinner')).toBeNull();
    expect(item.querySelector('.indicator-still')).not.toBeNull();
  });

  it('shows how many sessions are working', () => {
    renderStatusBar({ workingCount: 3 });
    expect(screen.getByText('3 working')).toBeDefined();
  });

  it('opens the card picker from the shortcut hint', async () => {
    const onOpenPicker = vi.fn();
    renderStatusBar({ onOpenPicker });
    await userEvent.click(screen.getByRole('button', { name: 'Open a card (Ctrl+K)' }));
    expect(onOpenPicker).toHaveBeenCalledOnce();
  });

  it('shows the desktop notifications toggle pressed only while they are on', () => {
    const { rerender } = renderStatusBar();
    const bell = () => screen.getByRole('button', { name: 'Desktop notifications' });
    expect(bell().getAttribute('aria-pressed')).toBe('false');
    rerender(
      <StatusBar
        waitingCount={0}
        workingCount={0}
        pausedCount={0}
        usage={null}
        onOpenWaiting={vi.fn()}
        onOpenPicker={vi.fn()}
        connection={connected}
        spaces={spaces}
        spaceId={null}
        onSpaceChange={vi.fn()}
        notifications={{ ...notificationsOff, enabled: true }}
        release={null}
      />,
    );
    expect(bell().getAttribute('aria-pressed')).toBe('true');
  });

  it('toggles desktop notifications from the bell', async () => {
    const onToggle = vi.fn();
    renderStatusBar({ notifications: { ...notificationsOff, onToggle } });
    await userEvent.click(screen.getByRole('button', { name: 'Desktop notifications' }));
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('disables the bell and says why when notifications are unavailable', async () => {
    const onToggle = vi.fn();
    renderStatusBar({
      notifications: { enabled: false, unavailableReason: 'Blocked by the browser', onToggle },
    });
    const bell = screen.getByRole<HTMLButtonElement>('button', { name: 'Desktop notifications' });
    expect(bell.disabled).toBe(true);
    expect(bell.title).toBe('Blocked by the browser');
    await userEvent.click(bell);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('shows the connection failure and says nothing while connected', () => {
    const { rerender } = renderStatusBar();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    rerender(
      <StatusBar
        waitingCount={0}
        workingCount={0}
        pausedCount={0}
        usage={null}
        onOpenWaiting={vi.fn()}
        onOpenPicker={vi.fn()}
        connection={{ status: 'failed', message: 'The server answered 500' }}
        spaces={spaces}
        spaceId={null}
        onSpaceChange={vi.fn()}
        notifications={notificationsOff}
        release={null}
      />,
    );
    expect(screen.getByRole('alert').textContent).toBe('The server answered 500');
  });
});

const menuButton = (value: string) => screen.getByRole('button', { name: `Space: ${value}` });
const pathField = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Project path' });

async function openNewSpace() {
  await userEvent.click(menuButton('All spaces'));
  await userEvent.click(screen.getByRole('menuitem', { name: 'New space' }));
}

function renderAddProjectForm(onAdded = vi.fn(), onCancel = vi.fn()) {
  render(<AddProjectForm className="settings-add-project" onAdded={onAdded} onCancel={onCancel} />);
  return { onAdded, onCancel };
}

describe('StatusBar on a phone', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows no bar at all while the board is connected', () => {
    emulateScreenWidth(390);
    const { container } = renderStatusBar({
      waitingCount: 2,
      workingCount: 1,
      pausedCount: 1,
      usage: usageSeen(1),
    });
    expect(container.querySelector('.status-bar')).toBeNull();
    expect(screen.queryByText('1 working')).toBeNull();
    expect(screen.queryByRole('button', { name: '2 need you' })).toBeNull();
  });

  it('shows only the connection problem when the board lost its connection', () => {
    emulateScreenWidth(390);
    renderStatusBar({ workingCount: 1, connection: { status: 'failed', message: 'offline' } });
    expect(screen.getByText(/offline/)).toBeDefined();
    expect(screen.queryByText('1 working')).toBeNull();
  });

  it('still says when the board lost its connection', () => {
    emulateScreenWidth(390);
    renderStatusBar({ connection: { status: 'failed', message: 'offline' } });
    expect(screen.getByText(/offline/)).toBeDefined();
  });
});

describe('SpaceMenu', () => {
  beforeEach(() => {
    createSpace.mockReset();
  });

  it('shows the current space, or All spaces when none is chosen', () => {
    const { rerender } = render(<SpaceMenu spaces={spaces} spaceId={null} onChange={vi.fn()} />);
    expect(menuButton('All spaces')).toBeDefined();
    rerender(<SpaceMenu spaces={spaces} spaceId={2} onChange={vi.fn()} />);
    expect(menuButton('beta')).toBeDefined();
  });

  it('lists all spaces and each space with the current one checked', async () => {
    render(<SpaceMenu spaces={spaces} spaceId={2} onChange={vi.fn()} />);
    await userEvent.click(menuButton('beta'));
    const items = screen.getAllByRole('menuitemradio');
    expect(items.map((item) => item.textContent)).toEqual(['All spaces', 'alpha', 'beta']);
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'true',
    ]);
    expect(screen.getByRole('menuitem', { name: 'New space' })).toBeDefined();
  });

  it('reports the chosen space and null for all spaces, closing the menu', async () => {
    const onChange = vi.fn();
    render(<SpaceMenu spaces={spaces} spaceId={null} onChange={onChange} />);
    await userEvent.click(menuButton('All spaces'));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'beta' }));
    expect(onChange).toHaveBeenLastCalledWith(2);
    expect(screen.queryByRole('menu')).toBeNull();
    await userEvent.click(menuButton('All spaces'));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'All spaces' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('closes on Escape and returns focus to its button', async () => {
    render(<SpaceMenu spaces={spaces} spaceId={null} onChange={vi.fn()} />);
    await userEvent.click(menuButton('All spaces'));
    expect(screen.getByRole('menu')).toBeDefined();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(menuButton('All spaces'));
  });

  it('closes when Tab moves focus out of the menu', async () => {
    render(
      <>
        <SpaceMenu spaces={spaces} spaceId={null} onChange={vi.fn()} />
        <button type="button">After</button>
      </>,
    );
    await userEvent.click(menuButton('All spaces'));
    await userEvent.tab();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('moves between items with the arrow keys', async () => {
    render(<SpaceMenu spaces={spaces} spaceId={null} onChange={vi.fn()} />);
    await userEvent.click(menuButton('All spaces'));
    expect(document.activeElement?.textContent).toBe('All spaces');
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement?.textContent).toBe('alpha');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    expect(document.activeElement?.textContent).toBe('New space');
  });

  it('draws New space as the same tab as New list and New session, above the spaces', async () => {
    render(<SpaceMenu spaces={spaces} spaceId={null} onChange={vi.fn()} />);
    await userEvent.click(menuButton('All spaces'));
    const newSpace = screen.getByRole('menuitem', { name: 'New space' });
    expect(newSpace.classList.contains('picker-new-session')).toBe(true);
    expect(newSpace.classList.contains('plan-list-new')).toBe(true);
    expect(newSpace.querySelector('svg')).not.toBeNull();
    expect(newSpace.compareDocumentPosition(screen.getAllByRole('menuitemradio')[0] as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('creates a space from New space and switches to it', async () => {
    createSpace.mockResolvedValue({ id: 9, name: 'gamma', folders: ['/g'], createdAt: '' });
    const onChange = vi.fn();
    render(<SpaceMenu spaces={spaces} spaceId={null} onChange={onChange} />);
    await openNewSpace();
    const form = screen.getByRole('form', { name: 'New space' });
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Name' }), ' gamma ');
    listFolders.mockImplementation(emptyListingAt);
    await chooseFolder(screen.getByRole('button', { name: /^Folder 1:/ }), '/g');
    expect(form.isConnected).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Create space' }));
    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith(9);
    });
    expect(createSpace).toHaveBeenCalledWith('gamma', ['/g']);
    expect(form.isConnected).toBe(false);
  });

  it('closes the new space form on Escape', async () => {
    render(<SpaceMenu spaces={spaces} spaceId={null} onChange={vi.fn()} />);
    await openNewSpace();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('form', { name: 'New space' })).toBeNull();
    expect(document.activeElement).toBe(menuButton('All spaces'));
  });
});

describe('AddProjectForm', () => {
  beforeEach(() => {
    addProject.mockReset();
  });

  it('adds the trimmed path and reports the new project', async () => {
    addProject.mockResolvedValue({ id: 9, name: 'gamma', path: '/g' });
    const { onAdded } = renderAddProjectForm();
    await userEvent.type(pathField(), ' /g ');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => {
      expect(onAdded).toHaveBeenCalledWith(9);
    });
    expect(addProject).toHaveBeenCalledWith('/g');
  });

  it('shows the error and keeps the path when adding the project fails', async () => {
    addProject.mockRejectedValue(new Error('Not a directory'));
    const { onAdded } = renderAddProjectForm();
    await userEvent.type(pathField(), '/nope');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Not a directory');
    expect(pathField().value).toBe('/nope');
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('says a path is needed instead of ignoring an empty submit', async () => {
    renderAddProjectForm();
    fireEvent.submit(screen.getByRole('button', { name: 'Add' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Enter the path of a project folder',
    );
    expect(addProject).not.toHaveBeenCalled();
    await userEvent.type(pathField(), '/');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('cancels on Escape', async () => {
    const { onCancel } = renderAddProjectForm();
    expect(document.activeElement).toBe(pathField());
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
  });
});
