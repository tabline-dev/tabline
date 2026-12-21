import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  ListedDevice,
  PairingLink,
  RelayServerView,
  RemoteView,
  TelegramStatus,
} from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emulateScreenWidth } from './screen-width.ts';
import { expectSidePanelLook } from './side-panel-look.ts';

const {
  getRemoteStatus,
  setRemoteEnabled,
  listDevices,
  revokeDevice,
  startPairing,
  startDeviceLink,
  saveDevicePermissions,
  listSessions,
  getTelegramStatus,
  getRelayServer,
  listSshKeys,
} = vi.hoisted(() => ({
  getRemoteStatus: vi.fn(),
  setRemoteEnabled: vi.fn(),
  listDevices: vi.fn(),
  revokeDevice: vi.fn(),
  startPairing: vi.fn(),
  startDeviceLink: vi.fn(),
  saveDevicePermissions: vi.fn(),
  listSessions: vi.fn(),
  getTelegramStatus: vi.fn(),
  getRelayServer: vi.fn(),
  listSshKeys: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => ({
  getRemoteStatus,
  setRemoteEnabled,
  listDevices,
  revokeDevice,
  startPairing,
  startDeviceLink,
  saveDevicePermissions,
  listSessions,
  reportScreen: () => Promise.resolve(),
  getMachine: () => Promise.resolve({ userHome: '/home/ann' }),
  getTelegramStatus,
  getTelegramInstructions: () => new Promise(() => undefined),
  getBotProfile: () => new Promise(() => undefined),
  getRelayServer,
  listSshKeys,
}));

const noServer: RelayServerView = {
  settings: null,
  hostKey: null,
  relayUrl: null,
  relayReachable: false,
  deployedVersion: null,
  boardRelayVersion: '0.1.0+aaaaaaaaaaaa',
  job: null,
};

beforeEach(() => {
  getRelayServer.mockReset();
  getRelayServer.mockResolvedValue(noServer);
  listSshKeys.mockReset();
  listSshKeys.mockResolvedValue({ keys: [], agent: true });
});

const stylesheet = readFileSync(`${import.meta.dirname}/../src/styles.css`, 'utf8');

const { RemoteView: RemoteTab, remotePollMs } = await import('../src/components/RemoteView.tsx');
const { devicesPollMs } = await import('../src/components/RemoteDevices.tsx');
const { remoteHashOf } = await import('../src/workbench/view.ts');

function openCategory(category: Parameters<typeof remoteHashOf>[0]) {
  window.history.replaceState(null, '', remoteHashOf(category));
}

const tree = () => screen.getByRole('tree', { name: 'Remote categories' });
const category = (name: string) =>
  within(tree()).getByRole('treeitem', { name: new RegExp(`^${name},`) });
const sectionTitles = () =>
  screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);

const connected: RemoteView = {
  configured: true,
  enabled: true,
  relayUrl: 'https://tracker.example',
  tunnel: 'connected',
  lastError: null,
  viewer: 'local',
};

const phone: ListedDevice = {
  id: 1,
  name: 'iPhone Safari',
  createdAt: '2026-12-01T09:30:00.000Z',
  pairedAt: '2026-12-01T09:30:00.000Z',
  lastSeenAt: null,
  signedOutAt: null,
  linkExpiresAt: null,
  permissions: {
    access: 'full',
    sees: 'own',
    selectedSessionIds: [],
    canCreateSessions: true,
    allowedFolders: [],
    sessionLimit: null,
  },
};

describe('the Remote access category', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    getRemoteStatus.mockReset();
    setRemoteEnabled.mockReset();
    listDevices.mockReset();
    listDevices.mockResolvedValue([]);
    revokeDevice.mockReset();
    startPairing.mockReset();
    getTelegramStatus.mockReset();
    getTelegramStatus.mockReturnValue(new Promise(() => undefined));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('tells how to set remote access up when it is not', async () => {
    getRemoteStatus.mockResolvedValue({
      configured: false,
      enabled: false,
      relayUrl: null,
      tunnel: 'off',
      lastError: null,
      viewer: 'local',
    });
    render(<RemoteTab />);
    const choice = await screen.findByRole('region', { name: 'Open this board from your phone' });
    expect(within(choice).getAllByRole('button')).toHaveLength(1);
    expect(
      within(choice).getByRole('link', { name: 'Join the waitlist' }).getAttribute('href'),
    ).toBe('#profile');
    expect(screen.getByText('Not set up')).toBeDefined();
    expect(screen.getByText('This board opens only on this machine')).toBeDefined();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Devices' })).toBeNull();
    await userEvent.click(within(choice).getByRole('button', { name: 'Set up' }));
    const checklist = await screen.findByRole('region', { name: 'Set up your own server' });
    expect(within(checklist).getByRole('form', { name: 'Server settings' })).toBeDefined();
  });

  it('shows it is on with the address, the devices and the switch, and asks for nothing', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockResolvedValue([phone]);
    render(<RemoteTab />);
    expect(await screen.findByText('https://tracker.example')).toBeDefined();
    expect(screen.getByText('On')).toBeDefined();
    expect(
      await screen.findByText('Reachable at https://tracker.example · 1 device paired'),
    ).toBeDefined();
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe(
      'https://tracker.example',
    );
    expect(screen.getByRole('switch', { name: 'Remote access' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('groups a working setup into blocks that name what each one is for', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockResolvedValue([phone]);
    render(<RemoteTab />);
    const connection = await screen.findByRole('region', { name: 'Connection' });
    expect(connection.getAttribute('aria-describedby')).toBeNull();
    expect(
      within(connection).getByRole('switch', { name: 'Remote access' }).closest('.remote-block'),
    ).toBe(connection);
    const devices = screen.getByRole('region', { name: 'Devices' });
    const head = devices.closest('.panel-page')?.firstElementChild;
    expect(head?.classList.contains('category-page-head')).toBe(true);
    expect(head?.contains(devices)).toBe(false);
    const add = within(devices).getByRole('button', { name: 'Add a device' });
    expect(add.textContent).toBe('');
    expect(add.title).toBe('Add a device');
    expect(await within(devices).findByText('iPhone Safari')).toBeDefined();
    expect(screen.queryByText('Manage')).toBeNull();
  });

  it('labels the switch by its title alone, with no hint and no tooltip', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    const toggle = await screen.findByRole('switch', { name: 'Remote access' });
    const connection = screen.getByRole('region', { name: 'Connection' });
    expect(screen.queryByText('Keep a tunnel to the relay open while the board runs')).toBeNull();
    expect(connection.querySelector('.lead-hint')).toBeNull();
    expect(toggle.hasAttribute('title')).toBe(false);
  });

  it('shows why the tunnel keeps reconnecting', async () => {
    getRemoteStatus.mockResolvedValue({
      ...connected,
      tunnel: 'reconnecting',
      lastError: 'Could not reach the relay: connect ECONNREFUSED',
    });
    render(<RemoteTab />);
    expect(await screen.findByText('Problem')).toBeDefined();
    expect(screen.getByText('Could not reach the relay: connect ECONNREFUSED')).toBeDefined();
  });

  it('offers a switched off board only the switch and its server', async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, enabled: false, tunnel: 'off' });
    setRemoteEnabled.mockResolvedValue({ ...connected, tunnel: 'connecting' });
    render(<RemoteTab />);
    const toggle = await screen.findByRole('switch', { name: 'Remote access' });
    expect(screen.queryByText('Turn it on to open this board from your phone.')).toBeNull();
    const page = screen.getByRole('region', { name: 'Remote access' });
    await within(page).findByRole('button', { name: 'Connect to it' });
    expect(
      within(page)
        .getAllByRole('button')
        .filter((button) => !button.matches('.pane-button'))
        .map((button) => button.textContent),
    ).toEqual(['Set up over SSH', 'Connect to it']);
    await userEvent.click(toggle);
    expect(setRemoteEnabled).toHaveBeenCalledWith(true);
    expect(await screen.findByText('Connecting…')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Add a device' })).toBeDefined();
  });

  it('puts the controls of a device at the top of its card, above its facts', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockResolvedValue([phone]);
    render(<RemoteTab />);
    const remove = await screen.findByRole('button', { name: 'Remove iPhone Safari' });
    const card = remove.closest('li');
    expect(card?.firstElementChild?.contains(remove)).toBe(true);
    expect(
      within(card as HTMLElement)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Access', 'Last seen', 'Paired']);
  });

  const placeOf = (name: string) => {
    const { left, top, width, height } = screen.getByRole('region', { name }).style;
    return [left, top, width, height];
  };

  it('gives the devices half of the page and remembers another share', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockResolvedValue([phone]);
    const label = 'Resize Connection and Server against Devices';
    const first = render(<RemoteTab />);
    const splitter = await screen.findByRole('separator', { name: label });
    expect(placeOf('Devices')).toEqual(['50%', '0%', '50%', '100%']);
    fireEvent.keyDown(splitter, { key: 'ArrowLeft' });
    expect(placeOf('Devices')).toEqual(['45%', '0%', '55%', '100%']);
    first.unmount();
    render(<RemoteTab />);
    const again = await screen.findByRole('separator', { name: label });
    expect(again.getAttribute('aria-valuenow')).toBe('45');
    fireEvent.doubleClick(again);
    expect(again.getAttribute('aria-valuenow')).toBe('50');
  });

  it('moves and maximizes a block like a pane of a session', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockResolvedValue([phone]);
    render(<RemoteTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'Devices pane menu' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Left' }));
    expect(placeOf('Devices')).toEqual(['0%', '0%', '50%', '100%']);
    expect(placeOf('Server').slice(0, 1)).toEqual(['50%']);
    await userEvent.click(screen.getByRole('button', { name: 'Maximize Server pane' }));
    expect(placeOf('Server')).toEqual(['0%', '0%', '100%', '100%']);
    expect(screen.queryByRole('region', { name: 'Devices' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Maximize Server pane' }));
    expect(screen.getByRole('region', { name: 'Devices' })).toBeDefined();
  });

  it('shows the devices only beside Remote access', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockResolvedValue([phone]);
    render(<RemoteTab />);
    expect(await screen.findByRole('region', { name: 'Devices' })).toBeDefined();
    await userEvent.click(category('Telegram'));
    expect(screen.queryByRole('region', { name: 'Devices' })).toBeNull();
  });

  it('lets a paired device be removed while remote access is off', async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, enabled: false, tunnel: 'off' });
    listDevices.mockResolvedValue([phone]);
    render(<RemoteTab />);
    expect(await screen.findByText('iPhone Safari')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Add a device' })).toBeNull();
  });

  it('switches remote access off and shows the answer', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    setRemoteEnabled.mockResolvedValue({ ...connected, enabled: false, tunnel: 'off' });
    render(<RemoteTab />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Remote access' }));
    expect(setRemoteEnabled).toHaveBeenCalledWith(false);
    expect(await screen.findByText('Off')).toBeDefined();
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  });

  it('follows the tunnel state while it is shown', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getRemoteStatus.mockResolvedValueOnce({ ...connected, tunnel: 'connecting' });
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    expect(await screen.findByText('Connecting…')).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(remotePollMs);
    });
    expect(screen.getByText('On')).toBeDefined();
  });

  it('shows a failed switch', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    setRemoteEnabled.mockRejectedValue(new Error('Remote access is not set up'));
    render(<RemoteTab />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Remote access' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Remote access is not set up');
    expect(alert.closest('.remote-block')).toBe(screen.getByRole('region', { name: 'Connection' }));
  });

  it('calls remote access a problem while its status cannot be loaded', async () => {
    getRemoteStatus.mockRejectedValue(new Error('connect ECONNREFUSED'));
    render(<RemoteTab />);
    const access = screen.getByRole('region', { name: 'Remote access' });
    expect(
      await within(access).findByText(
        'Could not load the status: connect ECONNREFUSED. Trying again…',
      ),
    ).toBeDefined();
    expect(within(access).getByText('Problem')).toBeDefined();
    expect(
      await within(tree()).findByRole('treeitem', { name: 'Remote access, problem' }),
    ).toBeDefined();
  });

  it('keeps remote access and its devices out of reach of a remote viewer', async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, viewer: 'remote' });
    render(<RemoteTab />);
    expect(await screen.findByText(/managed on the board's own machine/)).toBeDefined();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Devices' })).toBeNull();
    expect(listDevices).not.toHaveBeenCalled();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(getRelayServer).not.toHaveBeenCalled();
  });
});

describe('the devices under Remote access', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    getTelegramStatus.mockReset();
    getTelegramStatus.mockReturnValue(new Promise(() => undefined));
    getRemoteStatus.mockReset();
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockReset();
    revokeDevice.mockReset();
    startPairing.mockReset();
    startDeviceLink.mockReset();
    saveDevicePermissions.mockReset();
    listSessions.mockReset();
    listSessions.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists each paired device with when it was paired and last seen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-04T10:00:00Z') });
    listDevices.mockResolvedValue([
      phone,
      {
        ...phone,
        id: 2,
        name: 'Tablet',
        createdAt: '2026-12-02T08:00:00.000Z',
        pairedAt: '2026-12-02T08:00:00.000Z',
        lastSeenAt: '2026-12-04T09:55:00.000Z',
      },
    ]);
    render(<RemoteTab />);
    const list = await screen.findByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/iPhone Safari.*Last seenNot seen yet.*Paired1 Dec/) as unknown,
      expect.stringMatching(/Tablet.*Last seen5 min ago.*Paired2 Dec/) as unknown,
    ]);
  });

  it('keeps the underlying state beside a pending link', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-20T10:00:00Z') });
    listDevices.mockResolvedValue([
      {
        ...phone,
        signedOutAt: '2026-12-18T10:00:00.000Z',
        linkExpiresAt: '2026-12-20T10:09:00.000Z',
      },
    ]);
    render(<RemoteTab />);
    const row = within(await screen.findByRole('list')).getByRole('listitem');
    expect(row.textContent).toContain('Signed out2 d agoLink expiresin 9 min');
  });

  it('shows whether each device is active, inactive, signed out or waiting on a new link', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-20T10:00:00Z') });
    listDevices.mockResolvedValue([
      { ...phone, id: 1, name: 'Laptop', lastSeenAt: '2026-12-20T09:58:00.000Z' },
      { ...phone, id: 2, name: 'Санжи', lastSeenAt: '2026-12-01T09:30:01.000Z' },
      {
        ...phone,
        id: 3,
        name: 'Tablet',
        lastSeenAt: '2026-12-20T07:00:00.000Z',
        signedOutAt: '2026-12-20T08:00:00.000Z',
      },
      {
        ...phone,
        id: 4,
        name: 'Work phone',
        lastSeenAt: '2026-12-02T10:00:00.000Z',
        linkExpiresAt: '2026-12-20T10:04:00.000Z',
      },
    ]);
    render(<RemoteTab />);
    const list = await screen.findByRole('list');
    const rows = within(list).getAllByRole('listitem');
    const statusOf = (row: HTMLElement) => row.querySelector('.status-indicator');
    expect(rows.map((row) => statusOf(row)?.textContent)).toEqual([
      'Active',
      'Inactive',
      'Signed out',
      'Link pending',
    ]);
    expect(rows.map((row) => statusOf(row)?.getAttribute('data-tone'))).toEqual([
      'on',
      'off',
      'off',
      'pending',
    ]);
    expect(rows[0]?.textContent).toContain('Last seen2 min ago');
    expect(rows[1]?.textContent).toContain('Last seen19 d ago');
    expect(rows[2]?.textContent).toContain('Signed out2 h ago');
    expect(rows[3]?.textContent).toContain('Link expiresin 4 min');
    for (const row of rows) {
      expect(within(row).getByRole('button', { name: /^New link for / })).toBeDefined();
      expect(within(row).getByRole('button', { name: /^Remove / })).toBeDefined();
    }
  });

  it('gives a device a new link, shown like a new pairing, and tells when the device used it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-20T10:00:00Z') });
    const lost = { ...phone, name: 'Санжи', lastSeenAt: '2026-12-01T09:30:01.000Z' };
    listDevices.mockResolvedValue([lost]);
    startDeviceLink.mockResolvedValue({
      code: 'again',
      url: 'https://tracker.example/pair#again',
      expiresAt: '2026-12-20T10:05:00.000Z',
    });
    render(<RemoteTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'New link for Санжи' }));
    expect(startDeviceLink).toHaveBeenCalledWith(1);
    const dialog = screen.getByRole('dialog', { name: 'New link for Санжи' });
    expect(
      await within(dialog).findByRole('img', { name: 'QR code of the pairing link' }),
    ).toBeDefined();
    expect(within(dialog).getByText('https://tracker.example/pair#again')).toBeDefined();
    expect(within(dialog).getByText(/^Expires in (5:00|4:5\d)$/)).toBeDefined();
    listDevices.mockResolvedValue([
      { ...lost, pairedAt: '2026-12-20T10:01:00.000Z', lastSeenAt: '2026-12-20T10:01:00.000Z' },
    ]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(devicesPollMs);
    });
    expect(within(dialog).getByRole('status').textContent).toBe(
      'The device is paired with the board.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'New link for Санжи' })).toBeNull();
  });

  it('asks for another new link once the first one expired', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-20T10:00:00Z') });
    listDevices.mockResolvedValue([phone]);
    startDeviceLink.mockResolvedValue({
      code: 'again',
      url: 'https://tracker.example/pair#again',
      expiresAt: '2026-12-20T10:05:00.000Z',
    });
    render(<RemoteTab />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'New link for iPhone Safari' }),
    );
    await screen.findByRole('img', { name: 'QR code of the pairing link' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000);
    });
    await userEvent.click(screen.getByRole('button', { name: 'New code' }));
    expect(startDeviceLink).toHaveBeenCalledTimes(2);
  });

  it('says when no device is paired', async () => {
    listDevices.mockResolvedValue([]);
    render(<RemoteTab />);
    expect(
      await screen.findByText('No device is paired. Add one to open this board on it.'),
    ).toBeDefined();
  });

  it('removes a device and shows the list without it', async () => {
    listDevices.mockResolvedValueOnce([phone]).mockResolvedValue([]);
    revokeDevice.mockResolvedValue(undefined);
    render(<RemoteTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove iPhone Safari' }));
    expect(revokeDevice).toHaveBeenCalledWith(1);
    expect(
      await screen.findByText('No device is paired. Add one to open this board on it.'),
    ).toBeDefined();
  });

  it('shows the QR code and the link of a new pairing with what time is left', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-04T10:00:00Z') });
    listDevices.mockResolvedValue([]);
    const link: PairingLink = {
      code: 'one-time-code',
      url: 'https://tracker.example/pair#one-time-code',
      expiresAt: '2026-12-04T10:05:00.000Z',
    };
    startPairing.mockResolvedValue(link);
    render(<RemoteTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a device' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue to pairing' }));
    expect(await screen.findByRole('img', { name: 'QR code of the pairing link' })).toBeDefined();
    expect(screen.getByText('https://tracker.example/pair#one-time-code')).toBeDefined();
    expect(screen.getByText(/^Expires in (5:00|4:5\d)$/)).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(screen.getByText('This code has expired.')).toBeDefined();
    expect(screen.queryByRole('img', { name: 'QR code of the pairing link' })).toBeNull();
  });

  it('puts the pairing code away once a device has paired with it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-04T10:00:00Z') });
    listDevices
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        { ...phone, createdAt: '2026-12-04T10:00:30.000Z', pairedAt: '2026-12-04T10:00:30.000Z' },
      ]);
    startPairing.mockResolvedValue({
      code: 'c',
      url: 'https://tracker.example/pair#c',
      expiresAt: '2026-12-04T10:05:00.000Z',
    });
    render(<RemoteTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a device' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue to pairing' }));
    expect(await screen.findByRole('img', { name: 'QR code of the pairing link' })).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(devicesPollMs);
    });
    expect(screen.getByText('iPhone Safari')).toBeDefined();
    expect(screen.queryByRole('img', { name: 'QR code of the pairing link' })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('The device is paired with the board.');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'New device' })).toBeNull();
  });

  it('asks for the device profile before pairing and binds the chosen limits to the code', async () => {
    listDevices.mockResolvedValue([]);
    listSessions.mockResolvedValue([
      {
        session: { id: 'session-a', cwd: '/home/ann/work/app', title: 'Fix login' },
        projectName: 'app',
        projectPath: '/home/ann/work/app',
        cardTitle: 'Fix login',
      },
    ]);
    startPairing.mockResolvedValue({
      code: 'c',
      url: 'https://tracker.example/pair#c',
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    render(<RemoteTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a device' }));
    const dialog = screen.getByRole('dialog', { name: 'New device' });
    await userEvent.type(within(dialog).getByLabelText('Device name (optional)'), 'Anna');
    await userEvent.click(within(dialog).getByRole('radio', { name: /^Limited/ }));
    expect(within(dialog).getByText(/they are not a sandbox\./)).toBeDefined();
    await userEvent.click(
      within(dialog).getByRole('radio', { name: 'Sessions I choose, and the ones it starts' }),
    );
    expect(within(dialog).getByText(/starts new sessions only\s+from New session/)).toBeDefined();
    expect(
      within(dialog).getByText(/read-only while another of your\s+sessions works on them/),
    ).toBeDefined();
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: /Fix login/ }));
    await userEvent.type(within(dialog).getByLabelText('Sessions at a time'), '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue to pairing' }));
    expect(startPairing).toHaveBeenCalledWith({
      name: 'Anna',
      permissions: {
        access: 'limited',
        sees: 'selected',
        selectedSessionIds: ['session-a'],
        canCreateSessions: true,
        allowedFolders: [],
        sessionLimit: 2,
      },
    });
    expect(
      await within(dialog).findByRole('img', { name: 'QR code of the pairing link' }),
    ).toBeDefined();
  });

  it('refuses a session limit that is not a whole number from 1 to 100', async () => {
    listDevices.mockResolvedValue([]);
    render(<RemoteTab />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a device' }));
    const dialog = screen.getByRole('dialog', { name: 'New device' });
    await userEvent.click(within(dialog).getByRole('radio', { name: /^Limited/ }));
    await userEvent.type(within(dialog).getByLabelText('Sessions at a time'), '0');
    expect(within(dialog).getByText(/whole number from 1 to 100/)).toBeDefined();
    expect(
      within(dialog).getByRole('button', { name: 'Continue to pairing' }).hasAttribute('disabled'),
    ).toBe(true);
    expect(startPairing).not.toHaveBeenCalled();
  });

  it('shows the access of each device and edits it in the same dialog', async () => {
    const limitedPhone: ListedDevice = {
      ...phone,
      permissions: {
        access: 'limited',
        sees: 'own',
        selectedSessionIds: [],
        canCreateSessions: true,
        allowedFolders: ['/home/ann/work'],
        sessionLimit: 2,
      },
    };
    listDevices.mockResolvedValue([limitedPhone]);
    saveDevicePermissions.mockResolvedValue({ ...limitedPhone, permissions: phone.permissions });
    render(<RemoteTab />);
    expect(
      await screen.findByText('Limited · own sessions · up to 2 sessions in ~/work'),
    ).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Permissions of iPhone Safari' }));
    const dialog = screen.getByRole('dialog', { name: 'Permissions of iPhone Safari' });
    expect(within(dialog).getByText('~/work')).toBeDefined();
    expect(within(dialog).queryByLabelText('Device name (optional)')).toBeNull();
    await userEvent.click(within(dialog).getByRole('radio', { name: /^Full access/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(saveDevicePermissions).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ access: 'full' }),
    );
    expect(screen.queryByRole('dialog', { name: 'Permissions of iPhone Safari' })).toBeNull();
    expect(await screen.findByText('Full access')).toBeDefined();
  });
});

describe('RemoteView', () => {
  const signedOut: TelegramStatus = {
    state: 'signed-out',
    enabled: true,
    account: null,
    prerequisites: { plugin: true, bun: true },
    viewer: 'local',
    sessionBots: [],
  };

  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    getRemoteStatus.mockReset();
    listDevices.mockReset();
    listDevices.mockResolvedValue([]);
    getTelegramStatus.mockReset();
    getTelegramStatus.mockResolvedValue(signedOut);
  });

  it('draws its categories as the shared side panel with a titled header and side panel rows', () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    expectSidePanelLook(screen.getByRole('navigation', { name: 'Remote' }), 'Remote');
  });

  it('lists remote access and Telegram under the Remote title and shows Remote access first', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    expect(screen.getByRole('heading', { level: 1, name: 'Remote' })).toBeDefined();
    expect(
      within(tree())
        .getAllByRole('treeitem')
        .map((item) => item.textContent),
    ).toEqual(['Remote access', 'Telegram']);
    expect(category('Remote access').getAttribute('aria-selected')).toBe('true');
    expect(sectionTitles()).toEqual(['Remote access']);
    const access = screen.getByRole('region', { name: 'Remote access' });
    expect(screen.queryByText('Open this board from your phone through a relay.')).toBeNull();
    expect(await within(access).findByRole('switch')).toBeDefined();
  });

  it('draws an icon before each category and titles the page with its status beside it', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    for (const item of within(tree()).getAllByRole('treeitem')) {
      expect(item.firstElementChild?.tagName.toLowerCase()).toBe('svg');
      expect(item.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    }
    const access = screen.getByRole('region', { name: 'Remote access' });
    const title = within(access).getByRole('heading', { level: 2, name: 'Remote access' });
    const pill = title.nextElementSibling;
    expect(pill?.classList.contains('status-indicator')).toBe(true);
    expect(pill?.getAttribute('data-tone')).toBe(
      within(tree())
        .getByRole('treeitem', { name: /^Remote access,/ })
        .querySelector('.category-status-dot')
        ?.getAttribute('data-tone'),
    );
    expect(
      await within(tree()).findByRole('treeitem', {
        name: `Remote access, ${(pill?.textContent ?? '').toLowerCase()}`,
      }),
    ).toBeDefined();
  });

  it('shows no hint under the page or block titles', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockResolvedValue([phone]);
    render(<RemoteTab />);
    for (const name of ['Remote access', 'Telegram']) {
      await userEvent.click(category(name));
      const page = screen.getByRole('region', { name });
      expect(page.querySelector('.category-page-description')).toBeNull();
      for (const block of page.querySelectorAll('.remote-block')) {
        expect(block.getAttribute('aria-describedby')).toBeNull();
        expect(block.querySelector('.remote-block-head p')).toBeNull();
      }
    }
  });

  it('gives the session bots half of the page beside the account and the two bot forms', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    getTelegramStatus.mockResolvedValue({
      ...signedOut,
      state: 'signed-in',
      account: { userId: '1', username: 'ada', phone: null },
    });
    openCategory('telegram');
    render(<RemoteTab />);
    const bots = await screen.findByRole('region', { name: 'Session bots' });
    expect([bots.style.left, bots.style.width]).toEqual(['50%', '50%']);
    const forms = ['Reply instructions', 'Bot profile'].map(
      (name) => screen.getByRole('region', { name }).style,
    );
    expect(forms.map(({ left, width }) => [left, width])).toEqual([
      ['0%', '25%'],
      ['25%', '25%'],
    ]);
  });

  it('accents what the page is about and keeps the server in a block of its own', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    const connection = await screen.findByRole('region', { name: 'Connection' });
    expect(connection.classList.contains('remote-block-accented')).toBe(true);
    expect(within(connection).queryByRole('button', { name: 'Connect to it' })).toBeNull();
    const server = await screen.findByRole('region', { name: 'Server' });
    expect(server.classList.contains('remote-block-accented')).toBe(false);
    expect(within(server).getByRole('button', { name: 'Connect to it' })).toBeDefined();
  });

  it('sets the accented blocks apart by their surface, not by the accent colour', () => {
    const rules = [...stylesheet.matchAll(/([^{}]*remote-block-accented[^{}]*)\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const [, , body] of rules) expect(body).not.toContain('--accent');
    expect(stylesheet).toMatch(/\.remote-block-accented \{\s*background: var\(--surface-sunk\);/);
  });

  describe('on a phone', () => {
    beforeEach(() => {
      emulateScreenWidth(390);
    });

    afterEach(() => {
      emulateScreenWidth(1200);
    });

    const shownBlocks = (page: HTMLElement) =>
      within(page)
        .getAllByRole('region')
        .map((block) => block.getAttribute('aria-labelledby'))
        .map((id) => document.getElementById(id ?? '')?.textContent);
    const optionsOf = (page: HTMLElement) =>
      within(within(page).getByRole('group', { name: 'Shown block' }))
        .getAllByRole('button')
        .map((option) => option.getAttribute('aria-label'));

    it('shows one block of Remote access at a time, chosen by icons', async () => {
      getRemoteStatus.mockResolvedValue(connected);
      listDevices.mockResolvedValue([phone]);
      render(<RemoteTab />);
      const page = screen.getByRole('region', { name: 'Remote access' });
      await within(page).findByRole('region', { name: 'Connection' });
      expect(optionsOf(page)).toEqual(['Connection', 'Server', 'Devices']);
      expect(shownBlocks(page)).toEqual(['Connection']);
      await userEvent.click(within(page).getByRole('button', { name: 'Server' }));
      expect(shownBlocks(page)).toEqual(['Server']);
      await userEvent.click(within(page).getByRole('button', { name: 'Devices' }));
      expect(shownBlocks(page)).toEqual(['Devices']);
      expect(
        within(page).getByRole('button', { name: 'Devices' }).getAttribute('aria-pressed'),
      ).toBe('true');
    });

    it('shows one block of Telegram at a time', async () => {
      getRemoteStatus.mockResolvedValue(connected);
      getTelegramStatus.mockResolvedValue({
        ...signedOut,
        state: 'signed-in',
        account: { userId: '1', username: 'ada', phone: null },
      });
      render(<RemoteTab />);
      await userEvent.click(category('Telegram'));
      const page = screen.getByRole('region', { name: 'Telegram' });
      await within(page).findByRole('region', { name: 'Telegram account' });
      expect(optionsOf(page)).toEqual([
        'Telegram account',
        'Session bots',
        'Reply instructions',
        'Bot profile',
      ]);
      expect(shownBlocks(page)).toEqual(['Telegram account']);
      await userEvent.click(within(page).getByRole('button', { name: 'Session bots' }));
      expect(shownBlocks(page)).toEqual(['Session bots']);
    });

    it('offers no icons while there is only the setup to show', async () => {
      getRemoteStatus.mockResolvedValue({ ...connected, configured: false, relayUrl: null });
      render(<RemoteTab />);
      await screen.findByRole('region', { name: 'Open this board from your phone' });
      expect(screen.queryByRole('group', { name: 'Shown block' })).toBeNull();
    });
  });

  it('draws the blocks like the panes of a session: titled bars with their buttons, without rounded frames', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    const connection = await screen.findByRole('region', { name: 'Connection' });
    expect(connection.querySelectorAll('.remote-block-head .pane-button')).toHaveLength(2);
    expect(stylesheet).not.toMatch(/\.remote-block\s*\{[^}]*(border-radius|border:|background)/);
    expect(stylesheet).toMatch(
      /\.remote-block-head \{[^}]*height: 1\.875rem;[^}]*background: var\(--surface-sunk\)/,
    );
  });

  it('shows one category at a time and keeps the chosen one in the address', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    await userEvent.click(category('Telegram'));
    expect(sectionTitles()).toEqual(['Telegram']);
    expect(screen.queryByRole('region', { name: 'Remote access' })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(category('Telegram').getAttribute('aria-selected')).toBe('true');
    expect(window.location.hash).toBe('#remote/telegram');
  });

  it('writes the category it opens on into the address without a new history entry', () => {
    window.history.replaceState(null, '', '#remote');
    const historyLength = window.history.length;
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    expect(window.location.hash).toBe('#remote/access');
    expect(window.history.length).toBe(historyLength);
  });

  it('opens Remote access for an old link to the own server category', () => {
    window.history.replaceState(null, '', '#remote/server');
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    expect(sectionTitles()).toEqual(['Remote access']);
    expect(window.location.hash).toBe('#remote/access');
  });

  it('opens the category the address names and follows a link to another one', () => {
    openCategory('telegram');
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    expect(category('Telegram').getAttribute('aria-selected')).toBe('true');
    expect(sectionTitles()).toEqual(['Telegram']);
    act(() => {
      window.history.replaceState(null, '', '#remote/access');
      window.dispatchEvent(new HashChangeEvent('hashchange', { newURL: window.location.href }));
    });
    expect(sectionTitles()).toEqual(['Remote access']);
  });

  it('moves through the categories with the arrow keys, Home and End', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab />);
    category('Remote access').focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(category('Telegram'));
    expect(sectionTitles()).toEqual(['Telegram']);
    await userEvent.keyboard('{Home}');
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toBe(category('Telegram'));
    await userEvent.keyboard('{Home}');
    expect(document.activeElement).toBe(category('Remote access'));
    expect(window.location.hash).toBe('#remote/access');
  });

  it('shows in the tree whether each category works, with no summary bar', async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, configured: false, relayUrl: null });
    render(<RemoteTab />);
    expect(
      await within(tree()).findByRole('treeitem', { name: 'Telegram, not set up' }),
    ).toBeDefined();
    expect(
      within(tree()).getByRole('treeitem', { name: 'Remote access, not set up' }),
    ).toBeDefined();
    expect(
      within(tree())
        .getAllByRole('treeitem')
        .map((item) => item.querySelector('.category-status-dot')?.getAttribute('data-tone')),
    ).toEqual(['off', 'off']);
    expect(document.querySelector('.category-bar')).toBeNull();
  });

  it('marks working categories on and a failing one as a problem in the tree', async () => {
    getRemoteStatus.mockResolvedValue({
      ...connected,
      tunnel: 'reconnecting',
      lastError: 'connect ECONNREFUSED',
    });
    listDevices.mockResolvedValue([phone, { ...phone, id: 2, name: 'Tablet' }]);
    getTelegramStatus.mockResolvedValue({
      ...signedOut,
      state: 'signed-in',
      account: { userId: '1', username: 'ada', phone: null },
    });
    render(<RemoteTab />);
    expect(await within(tree()).findByRole('treeitem', { name: 'Telegram, on' })).toBeDefined();
    const access = within(tree()).getByRole('treeitem', { name: 'Remote access, problem' });
    expect(access.querySelector('.category-status-dot')?.getAttribute('data-tone')).toBe('problem');
  });

  it("keeps relay management and the Telegram sign-in on the board's own machine", async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, viewer: 'remote' });
    getTelegramStatus.mockResolvedValue({ ...signedOut, viewer: 'remote' });
    render(<RemoteTab />);
    expect(await screen.findByText(/managed on the board's own machine/)).toBeDefined();
    await userEvent.click(category('Telegram'));
    const telegram = screen.getByRole('region', { name: 'Telegram' });
    expect(
      await within(telegram).findByText("Sign in to or out of Telegram on the board's own machine"),
    ).toBeDefined();
    expect(within(telegram).queryByRole('form', { name: 'Sign in to Telegram' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
