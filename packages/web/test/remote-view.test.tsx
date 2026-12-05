import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Device, PairingLink, RemoteView, TelegramStatus } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getRemoteStatus,
  setRemoteEnabled,
  listDevices,
  revokeDevice,
  startPairing,
  getTelegramStatus,
} = vi.hoisted(() => ({
  getRemoteStatus: vi.fn(),
  setRemoteEnabled: vi.fn(),
  listDevices: vi.fn(),
  revokeDevice: vi.fn(),
  startPairing: vi.fn(),
  getTelegramStatus: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => ({
  getRemoteStatus,
  setRemoteEnabled,
  listDevices,
  revokeDevice,
  startPairing,
  getTelegramStatus,
  getTelegramInstructions: () => new Promise(() => undefined),
  getBotProfile: () => new Promise(() => undefined),
  getRelayServer: () => new Promise(() => undefined),
  listSshKeys: () => new Promise(() => undefined),
}));

const { RemoteView: RemoteTab, remotePollMs } = await import('../src/components/RemoteView.tsx');
const { devicesPollMs } = await import('../src/components/RemoteDevices.tsx');

const connected: RemoteView = {
  configured: true,
  enabled: true,
  relayUrl: 'https://tracker.example',
  tunnel: 'connected',
  lastError: null,
  viewer: 'local',
};

const phone: Device = {
  id: 1,
  name: 'iPhone Safari',
  createdAt: '2026-12-01T09:30:00.000Z',
  lastSeenAt: null,
};

describe('the Remote access panel', () => {
  beforeEach(() => {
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
    render(<RemoteTab focusRequest={null} />);
    expect(await screen.findByText('trk remote connect https://your-relay')).toBeDefined();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Devices' })).toBeNull();
  });

  it('shows the relay, the tunnel state and the switch', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab focusRequest={null} />);
    expect(await screen.findByText('https://tracker.example')).toBeDefined();
    expect(screen.getByText('Connected')).toBeDefined();
    expect(screen.getByRole('switch', { name: 'Remote access' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('explains the switch once, in its hint and not again as a tooltip', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab focusRequest={null} />);
    const toggle = await screen.findByRole('switch', { name: 'Remote access' });
    expect(
      screen.getAllByText('Keep a tunnel to the relay open while the board runs'),
    ).toHaveLength(1);
    expect(toggle.hasAttribute('title')).toBe(false);
  });

  it('shows why the tunnel keeps reconnecting', async () => {
    getRemoteStatus.mockResolvedValue({
      ...connected,
      tunnel: 'reconnecting',
      lastError: 'Could not reach the relay: connect ECONNREFUSED',
    });
    render(<RemoteTab focusRequest={null} />);
    expect(await screen.findByText('Reconnecting…')).toBeDefined();
    expect(screen.getByText('Could not reach the relay: connect ECONNREFUSED')).toBeDefined();
  });

  it('switches remote access off and shows the answer', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    setRemoteEnabled.mockResolvedValue({ ...connected, enabled: false, tunnel: 'off' });
    render(<RemoteTab focusRequest={null} />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Remote access' }));
    expect(setRemoteEnabled).toHaveBeenCalledWith(false);
    expect(await screen.findByText('Off')).toBeDefined();
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  });

  it('follows the tunnel state while it is shown', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getRemoteStatus.mockResolvedValueOnce({ ...connected, tunnel: 'connecting' });
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab focusRequest={null} />);
    expect(await screen.findByText('Connecting…')).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(remotePollMs);
    });
    expect(screen.getByText('Connected')).toBeDefined();
  });

  it('shows a failed switch', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    setRemoteEnabled.mockRejectedValue(new Error('Remote access is not set up'));
    render(<RemoteTab focusRequest={null} />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Remote access' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Remote access is not set up');
  });

  it('keeps remote access and its devices out of reach of a remote viewer', async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, viewer: 'remote' });
    render(<RemoteTab focusRequest={null} />);
    expect(await screen.findByText(/managed on the board's own machine/)).toBeDefined();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Devices' })).toBeNull();
    expect(listDevices).not.toHaveBeenCalled();
    const ownServer = screen.getByRole('region', { name: 'Your own server' });
    expect(
      within(ownServer).getByText("Set up the server on the board's own machine."),
    ).toBeDefined();
    expect(within(ownServer).queryByRole('textbox')).toBeNull();
  });

  it('offers the own server both before and after remote access is set up', async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, configured: false, relayUrl: null });
    const { unmount } = render(<RemoteTab focusRequest={null} />);
    expect(await screen.findByRole('region', { name: 'Your own server' })).toBeDefined();
    unmount();
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab focusRequest={null} />);
    expect(await screen.findByRole('region', { name: 'Your own server' })).toBeDefined();
  });
});

describe('the devices under Remote access', () => {
  beforeEach(() => {
    getTelegramStatus.mockReset();
    getTelegramStatus.mockReturnValue(new Promise(() => undefined));
    getRemoteStatus.mockReset();
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockReset();
    revokeDevice.mockReset();
    startPairing.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists each paired device with when it was paired and last seen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-04T10:00:00Z') });
    listDevices.mockResolvedValue([
      phone,
      {
        id: 2,
        name: 'Tablet',
        createdAt: '2026-12-02T08:00:00.000Z',
        lastSeenAt: '2026-12-04T09:55:00.000Z',
      },
    ]);
    render(<RemoteTab focusRequest={null} />);
    const list = await screen.findByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/iPhone Safari.*Paired 1 Dec.*Not seen yet/) as unknown,
      expect.stringMatching(/Tablet.*Paired 2 Dec.*Last seen 5 min ago/) as unknown,
    ]);
  });

  it('says when no device is paired', async () => {
    listDevices.mockResolvedValue([]);
    render(<RemoteTab focusRequest={null} />);
    expect(await screen.findByText('No device is paired.')).toBeDefined();
  });

  it('revokes a device and shows the list without it', async () => {
    listDevices.mockResolvedValueOnce([phone]).mockResolvedValue([]);
    revokeDevice.mockResolvedValue(undefined);
    render(<RemoteTab focusRequest={null} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke iPhone Safari' }));
    expect(revokeDevice).toHaveBeenCalledWith(1);
    expect(await screen.findByText('No device is paired.')).toBeDefined();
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
    render(<RemoteTab focusRequest={null} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a device' }));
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
      .mockResolvedValue([{ ...phone, createdAt: '2026-12-04T10:00:30.000Z' }]);
    startPairing.mockResolvedValue({
      code: 'c',
      url: 'https://tracker.example/pair#c',
      expiresAt: '2026-12-04T10:05:00.000Z',
    });
    render(<RemoteTab focusRequest={null} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a device' }));
    expect(await screen.findByRole('img', { name: 'QR code of the pairing link' })).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(devicesPollMs);
    });
    expect(screen.getByText('iPhone Safari')).toBeDefined();
    expect(screen.queryByRole('img', { name: 'QR code of the pairing link' })).toBeNull();
  });
});

describe('RemoteView', () => {
  const signedOut: TelegramStatus = {
    state: 'signed-out',
    account: null,
    prerequisites: { plugin: true, bun: true },
    viewer: 'local',
  };

  beforeEach(() => {
    getRemoteStatus.mockReset();
    listDevices.mockReset();
    listDevices.mockResolvedValue([]);
    getTelegramStatus.mockReset();
    getTelegramStatus.mockResolvedValue(signedOut);
  });

  it('gathers remote access, the own server and Telegram in panels that say what each is for', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab focusRequest={null} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Remote' })).toBeDefined();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(['Remote access', 'Your own server', 'Telegram']);
    const descriptions = ['Remote access', 'Your own server', 'Telegram'].map(
      (name) =>
        screen.getByRole('region', { name }).querySelector('.panel-description')?.textContent,
    );
    expect(descriptions).toEqual([
      'Open this board from your phone through a relay.',
      'Run the relay on a server you own.',
      'Give every session its own Telegram bot.',
    ]);
    expect(
      await within(screen.getByRole('region', { name: 'Remote access' })).findByRole('switch'),
    ).toBeDefined();
  });

  it('spreads its panels over a grid that uses the full width of the view', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteTab focusRequest={null} />);
    const access = screen.getByRole('region', { name: 'Remote access' });
    expect(access.closest('.page')?.classList.contains('page-wide')).toBe(true);
    const grid = access.parentElement;
    expect(grid?.classList.contains('page-grid')).toBe(true);
    expect(grid?.children).toHaveLength(3);
    await within(access).findByRole('switch');
  });

  it('says at a glance that nothing is set up yet', async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, configured: false, relayUrl: null });
    render(<RemoteTab focusRequest={null} />);
    expect(await screen.findByText('Nothing is set up yet.')).toBeDefined();
  });

  it('sums up the relay, the paired devices and Telegram under the title', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    listDevices.mockResolvedValue([phone, { ...phone, id: 2, name: 'Tablet' }]);
    getTelegramStatus.mockResolvedValue({
      ...signedOut,
      state: 'signed-in',
      account: { userId: '1', username: 'ada', phone: null },
    });
    const { container } = render(<RemoteTab focusRequest={null} />);
    await waitFor(() => {
      expect(container.querySelector('.page-subtitle')?.textContent).toBe(
        'Relay connected · 2 devices · Telegram on',
      );
    });
  });

  it('brings the panel a link asked for into focus', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    const { rerender } = render(<RemoteTab focusRequest={{ panel: 'telegram' }} />);
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Telegram' }));
    rerender(<RemoteTab focusRequest={{ panel: 'server' }} />);
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Your own server' }));
    await screen.findByRole('switch');
  });

  it("keeps relay management and the Telegram sign-in on the board's own machine", async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, viewer: 'remote' });
    getTelegramStatus.mockResolvedValue({ ...signedOut, viewer: 'remote' });
    render(<RemoteTab focusRequest={null} />);
    const ownServer = screen.getByRole('region', { name: 'Your own server' });
    expect(
      await within(ownServer).findByText("Set up the server on the board's own machine."),
    ).toBeDefined();
    const telegram = screen.getByRole('region', { name: 'Telegram' });
    expect(
      await within(telegram).findByText(
        "Sign in or disconnect Telegram on the board's own machine",
      ),
    ).toBeDefined();
    expect(within(telegram).queryByRole('form', { name: 'Sign in to Telegram' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
