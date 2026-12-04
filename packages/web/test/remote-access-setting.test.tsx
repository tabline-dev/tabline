import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RemoteStatus } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getRemoteStatus, setRemoteEnabled } = vi.hoisted(() => ({
  getRemoteStatus: vi.fn(),
  setRemoteEnabled: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => ({ getRemoteStatus, setRemoteEnabled }));

const { RemoteAccessSetting, remotePollMs } = await import(
  '../src/components/RemoteAccessSetting.tsx'
);

const connected: RemoteStatus = {
  configured: true,
  enabled: true,
  relayUrl: 'https://tracker.example',
  tunnel: 'connected',
  lastError: null,
};

describe('RemoteAccessSetting', () => {
  beforeEach(() => {
    getRemoteStatus.mockReset();
    setRemoteEnabled.mockReset();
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
    });
    render(<RemoteAccessSetting />);
    expect(await screen.findByText('trk remote connect https://your-relay')).toBeDefined();
    expect(screen.queryByRole('switch')).toBeNull();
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
});
