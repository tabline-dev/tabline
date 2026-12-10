import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionProxy } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getSessionProxy: vi.fn(),
  saveSessionProxy: vi.fn(),
  restartWithNewProxy: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { ApiError } =
  await vi.importActual<typeof import('../src/api/client.ts')>('../src/api/client.ts');
const { SessionProxySection } = await import('../src/components/SessionProxySection.tsx');

const boardDefault = { url: 'http://proxy.lan:3128', noProxy: '', hasPassword: false };

function sessionProxy(proxy: Partial<SessionProxy>): SessionProxy {
  return { kind: 'board-default', custom: null, boardDefault: null, running: false, ...proxy };
}

const section = () => screen.findByRole('region', { name: 'Proxy' });

describe('SessionProxySection', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
  });

  it('names the board default proxy, or none, on the board default choice', async () => {
    client.getSessionProxy.mockResolvedValue(sessionProxy({ boardDefault }));
    const { unmount } = render(<SessionProxySection sessionId="s1" />);
    const choice = within(await section()).getByRole('radio', {
      name: 'Board default (http://proxy.lan:3128)',
    });
    expect((choice as HTMLInputElement).checked).toBe(true);
    unmount();
    client.getSessionProxy.mockResolvedValue(sessionProxy({}));
    render(<SessionProxySection sessionId="s1" />);
    expect(
      within(await section()).getByRole('radio', { name: 'Board default (none)' }),
    ).toBeDefined();
  });

  it('turns the proxy off for a stopped session without offering a restart', async () => {
    client.getSessionProxy.mockResolvedValue(sessionProxy({ boardDefault }));
    client.saveSessionProxy.mockResolvedValue(sessionProxy({ kind: 'off', boardDefault }));
    render(<SessionProxySection sessionId="s1" />);
    await userEvent.click(within(await section()).getByRole('radio', { name: 'Off' }));
    expect(client.saveSessionProxy).toHaveBeenCalledWith('s1', { kind: 'off' });
    expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
  });

  it('saves its own proxy with the stored password kept while the dots stay', async () => {
    client.getSessionProxy.mockResolvedValue(
      sessionProxy({
        kind: 'custom',
        custom: { url: 'http://ada@other.lan:8080', noProxy: '', hasPassword: true },
      }),
    );
    client.saveSessionProxy.mockResolvedValue(sessionProxy({ kind: 'custom' }));
    render(<SessionProxySection sessionId="s1" />);
    const url = within(await section()).getByRole('textbox', { name: 'Proxy URL' });
    expect((url as HTMLInputElement).value).toBe('http://ada:••••@other.lan:8080');
    await userEvent.type(
      within(await section()).getByRole('textbox', { name: 'No proxy for (optional)' }),
      'localhost',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save proxy' }));
    expect(client.saveSessionProxy).toHaveBeenCalledWith('s1', {
      kind: 'custom',
      url: 'http://ada@other.lan:8080',
      noProxy: 'localhost',
      keepPassword: true,
    });
  });

  it('asks for a restart after a change on a running session and restarts it', async () => {
    client.getSessionProxy.mockResolvedValue(sessionProxy({ running: true }));
    client.saveSessionProxy.mockResolvedValue(sessionProxy({ kind: 'off', running: true }));
    client.restartWithNewProxy.mockResolvedValue({ target: 'trk-1', sessionId: 's1' });
    render(<SessionProxySection sessionId="s1" />);
    await userEvent.click(within(await section()).getByRole('radio', { name: 'Off' }));
    expect(await screen.findByText('Applies after restart')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    expect(client.restartWithNewProxy).toHaveBeenCalledWith('s1');
    await vi.waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
    });
  });

  it('shows the refusal of the server in the section', async () => {
    client.getSessionProxy.mockResolvedValue(sessionProxy({}));
    client.saveSessionProxy.mockRejectedValue(
      new ApiError(400, 'SOCKS proxies are not supported by Claude Code, use an HTTP proxy'),
    );
    render(<SessionProxySection sessionId="s1" />);
    await userEvent.click(within(await section()).getByRole('radio', { name: 'Custom' }));
    expect(client.saveSessionProxy).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole('textbox', { name: 'Proxy URL' }), 'socks5://p:1080');
    await userEvent.click(screen.getByRole('button', { name: 'Save proxy' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'SOCKS proxies are not supported by Claude Code, use an HTTP proxy',
    );
  });
});
