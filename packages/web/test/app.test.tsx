import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { claimDevice } = vi.hoisted(() => ({ claimDevice: vi.fn() }));

vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client.ts')>()),
  claimDevice,
}));

vi.mock('../src/components/Workbench.tsx', () => ({
  Workbench: () => <p>The workbench</p>,
}));

async function freshApp() {
  vi.resetModules();
  const { App } = await import('../src/App.tsx');
  const token = await import('../src/api/token.ts');
  return { App, token };
}

describe('the board app', () => {
  beforeEach(() => {
    window.localStorage.clear();
    claimDevice.mockReset();
  });

  it('pairs a device from the pair link, keeps its token and opens the board', async () => {
    window.history.replaceState(null, '', '/pair#one-time-code');
    claimDevice.mockResolvedValue('device-token');
    const { App, token } = await freshApp();
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Pair' }));
    expect(await screen.findByText('The workbench')).toBeDefined();
    expect(claimDevice).toHaveBeenCalledWith('one-time-code', expect.any(String));
    expect(window.localStorage.getItem(token.storageKey)).toBe('device-token');
    expect(window.location.pathname).toBe('/');
    expect(window.location.hash).toBe('');
  });

  it('says the device is no longer paired when the board stops knowing its token', async () => {
    window.history.replaceState(null, '', '/');
    window.localStorage.setItem('tracker-token', 'device-token');
    const { App, token } = await freshApp();
    render(<App />);
    expect(screen.getByText('The workbench')).toBeDefined();
    act(() => {
      token.rejectToken('device-token', 'device-not-paired');
    });
    expect(screen.getByRole('alert').textContent).toContain(
      'This device is not paired with the board any more',
    );
  });

  it('shows the usual sign-in notice to a browser without a token', async () => {
    window.history.replaceState(null, '', '/');
    const { App } = await freshApp();
    render(<App />);
    expect(screen.getByRole('alert').textContent).toContain('link printed by tabline board');
  });
});
