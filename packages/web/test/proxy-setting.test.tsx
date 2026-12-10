import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getBoardProxy: vi.fn(),
  saveBoardProxy: vi.fn(),
  clearBoardProxy: vi.fn(),
  checkProxy: vi.fn(),
  restartStaleSessions: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { ApiError } =
  await vi.importActual<typeof import('../src/api/client.ts')>('../src/api/client.ts');
const { ProxySetting } = await import('../src/components/ProxySetting.tsx');

const urlField = () => screen.findByRole('textbox', { name: 'Proxy URL' });
const noProxyField = () => screen.getByRole('textbox', { name: 'No proxy for (optional)' });

describe('ProxySetting', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
  });

  it('shows the saved proxy with its password as dots', async () => {
    client.getBoardProxy.mockResolvedValue({
      proxy: { url: 'http://ada@proxy.lan:3128', noProxy: 'localhost', hasPassword: true },
      staleSessions: [],
    });
    render(<ProxySetting />);
    expect(((await urlField()) as HTMLInputElement).value).toBe('http://ada:••••@proxy.lan:3128');
    expect((noProxyField() as HTMLInputElement).value).toBe('localhost');
  });

  it('saves the proxy and keeps the stored password while the dots stay', async () => {
    client.getBoardProxy.mockResolvedValue({
      proxy: { url: 'http://ada@proxy.lan:3128', noProxy: '', hasPassword: true },
      staleSessions: [],
    });
    client.saveBoardProxy.mockResolvedValue({
      proxy: { url: 'http://ada@other.lan:8080', noProxy: '', hasPassword: true },
      staleSessions: [],
    });
    render(<ProxySetting />);
    const field = await urlField();
    await userEvent.clear(field);
    await userEvent.type(field, 'http://ada:••••@other.lan:8080');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(client.saveBoardProxy).toHaveBeenCalledWith({
      url: 'http://ada@other.lan:8080',
      noProxy: '',
      keepPassword: true,
    });
    expect(
      await screen.findByText('Proxy saved. It applies to sessions started from now on.'),
    ).toBeDefined();
  });

  it('clears the proxy', async () => {
    client.getBoardProxy.mockResolvedValue({
      proxy: { url: 'http://proxy.lan:3128', noProxy: '', hasPassword: false },
      staleSessions: [],
    });
    client.clearBoardProxy.mockResolvedValue({ proxy: null, staleSessions: [] });
    render(<ProxySetting />);
    await urlField();
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(client.clearBoardProxy).toHaveBeenCalled();
    expect(((await urlField()) as HTMLInputElement).value).toBe('');
  });

  it('shows the refusal of the server next to the fields', async () => {
    client.getBoardProxy.mockResolvedValue({ proxy: null, staleSessions: [] });
    client.saveBoardProxy.mockRejectedValue(
      new ApiError(400, 'SOCKS proxies are not supported by Claude Code, use an HTTP proxy'),
    );
    render(<ProxySetting />);
    await userEvent.type(await urlField(), 'socks5://proxy.lan:1080');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'SOCKS proxies are not supported by Claude Code, use an HTTP proxy',
    );
  });

  it('offers Clear only while a proxy is saved', async () => {
    client.getBoardProxy.mockResolvedValue({ proxy: null, staleSessions: [] });
    render(<ProxySetting />);
    await urlField();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('checks the proxy in the fields with the stored password while the dots stay', async () => {
    client.getBoardProxy.mockResolvedValue({
      proxy: { url: 'http://ada@proxy.lan:3128', noProxy: '', hasPassword: true },
      staleSessions: [],
    });
    client.checkProxy.mockResolvedValue({
      outcome: 'unreachable',
      message: 'Proxy unreachable: connection refused',
    });
    render(<ProxySetting />);
    await urlField();
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(client.checkProxy).toHaveBeenCalledWith({
      url: 'http://ada@proxy.lan:3128',
      noProxy: '',
      keepPassword: true,
    });
    expect(await screen.findByText('Proxy unreachable: connection refused')).toBeDefined();
  });

  it('offers to restart running sessions that still use the old proxy after a save', async () => {
    client.getBoardProxy.mockResolvedValue({ proxy: null, staleSessions: [] });
    client.saveBoardProxy.mockResolvedValue({
      proxy: { url: 'http://proxy.lan:3128', noProxy: '', hasPassword: false },
      staleSessions: [
        { id: 's1', title: 'Fix login' },
        { id: 's2', title: 'Video site does not load' },
      ],
    });
    client.restartStaleSessions.mockResolvedValue({
      sessions: [
        { id: 's1', title: 'Fix login', error: null },
        {
          id: 's2',
          title: 'Video site does not load',
          error: 'The board cannot tell how this session was started',
        },
      ],
    });
    render(<ProxySetting />);
    expect(screen.queryByRole('button', { name: 'Restart them' })).toBeNull();
    await userEvent.type(await urlField(), 'http://proxy.lan:3128');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const stale = await screen.findByRole('group', { name: 'Sessions on the old proxy' });
    expect(within(stale).getByText('2 running sessions still use the old proxy')).toBeDefined();
    expect(within(stale).getByText('Fix login')).toBeDefined();
    expect(within(stale).getByText('Video site does not load')).toBeDefined();
    await userEvent.click(within(stale).getByRole('button', { name: 'Restart them' }));
    expect(client.restartStaleSessions).toHaveBeenCalled();
    expect(
      await screen.findByText(
        'Video site does not load: The board cannot tell how this session was started',
      ),
    ).toBeDefined();
    expect(screen.getByText('1 running session still uses the old proxy')).toBeDefined();
    expect(screen.queryByText('Fix login')).toBeNull();
  });
});
