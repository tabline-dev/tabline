import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Device, PairingLink, RemoteView } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getRemoteStatus, setRemoteEnabled, listDevices, revokeDevice, startPairing } = vi.hoisted(
  () => ({
    getRemoteStatus: vi.fn(),
    setRemoteEnabled: vi.fn(),
    listDevices: vi.fn(),
    revokeDevice: vi.fn(),
    startPairing: vi.fn(),
  }),
);

vi.mock('../src/api/client.ts', () => ({
  getRemoteStatus,
  setRemoteEnabled,
  listDevices,
  revokeDevice,
  startPairing,
  getRelayServer: () => new Promise(() => undefined),
  listSshKeys: () => new Promise(() => undefined),
}));

const { RemoteAccessSetting, remotePollMs } = await import(
  '../src/components/RemoteAccessSetting.tsx'
);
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

describe('RemoteAccessSetting', () => {
  beforeEach(() => {
    getRemoteStatus.mockReset();
    setRemoteEnabled.mockReset();
    listDevices.mockReset();
    listDevices.mockResolvedValue([]);
    revokeDevice.mockReset();
    startPairing.mockReset();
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
    render(<RemoteAccessSetting />);
    expect(await screen.findByText('trk remote connect https://your-relay')).toBeDefined();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Devices' })).toBeNull();
  });

  it('shows the relay, the tunnel state and the switch', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteAccessSetting />);
    expect(await screen.findByText('https://tracker.example')).toBeDefined();
    expect(screen.getByText('Connected')).toBeDefined();
    expect(screen.getByRole('switch', { name: 'Remote access' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('shows why the tunnel keeps reconnecting', async () => {
    getRemoteStatus.mockResolvedValue({
      ...connected,
      tunnel: 'reconnecting',
      lastError: 'Could not reach the relay: connect ECONNREFUSED',
    });
    render(<RemoteAccessSetting />);
    expect(await screen.findByText('Reconnecting…')).toBeDefined();
    expect(screen.getByText('Could not reach the relay: connect ECONNREFUSED')).toBeDefined();
  });

  it('switches remote access off and shows the answer', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    setRemoteEnabled.mockResolvedValue({ ...connected, enabled: false, tunnel: 'off' });
    render(<RemoteAccessSetting />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Remote access' }));
    expect(setRemoteEnabled).toHaveBeenCalledWith(false);
    expect(await screen.findByText('Off')).toBeDefined();
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  });

  it('follows the tunnel state while it is shown', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getRemoteStatus.mockResolvedValueOnce({ ...connected, tunnel: 'connecting' });
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteAccessSetting />);
    expect(await screen.findByText('Connecting…')).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(remotePollMs);
    });
    expect(screen.getByText('Connected')).toBeDefined();
  });

  it('shows a failed switch', async () => {
    getRemoteStatus.mockResolvedValue(connected);
    setRemoteEnabled.mockRejectedValue(new Error('Remote access is not set up'));
    render(<RemoteAccessSetting />);
    await userEvent.click(await screen.findByRole('switch', { name: 'Remote access' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Remote access is not set up');
  });

  it('keeps remote access and its devices out of reach of a remote viewer', async () => {
    getRemoteStatus.mockResolvedValue({ ...connected, viewer: 'remote' });
    render(<RemoteAccessSetting />);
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
    const { unmount } = render(<RemoteAccessSetting />);
    expect(await screen.findByRole('region', { name: 'Your own server' })).toBeDefined();
    unmount();
    getRemoteStatus.mockResolvedValue(connected);
    render(<RemoteAccessSetting />);
    expect(await screen.findByRole('region', { name: 'Your own server' })).toBeDefined();
  });
});

describe('the devices under Remote access', () => {
  beforeEach(() => {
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
    render(<RemoteAccessSetting />);
    const list = await screen.findByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/iPhone Safari.*Paired 1 Dec.*Not seen yet/) as unknown,
      expect.stringMatching(/Tablet.*Paired 2 Dec.*Last seen 5 min ago/) as unknown,
    ]);
  });

  it('says when no device is paired', async () => {
    listDevices.mockResolvedValue([]);
    render(<RemoteAccessSetting />);
    expect(await screen.findByText('No device is paired.')).toBeDefined();
  });

  it('revokes a device and shows the list without it', async () => {
    listDevices.mockResolvedValueOnce([phone]).mockResolvedValue([]);
    revokeDevice.mockResolvedValue(undefined);
    render(<RemoteAccessSetting />);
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
    render(<RemoteAccessSetting />);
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
    render(<RemoteAccessSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a device' }));
    expect(await screen.findByRole('img', { name: 'QR code of the pairing link' })).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(devicesPollMs);
    });
    expect(screen.getByText('iPhone Safari')).toBeDefined();
    expect(screen.queryByRole('img', { name: 'QR code of the pairing link' })).toBeNull();
  });
});
