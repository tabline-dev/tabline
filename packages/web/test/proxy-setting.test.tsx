import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getBoardProxy: vi.fn(),
  saveBoardProxy: vi.fn(),
  clearBoardProxy: vi.fn(),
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
    });
    render(<ProxySetting />);
    expect(((await urlField()) as HTMLInputElement).value).toBe('http://ada:••••@proxy.lan:3128');
    expect((noProxyField() as HTMLInputElement).value).toBe('localhost');
  });

  it('saves the proxy and keeps the stored password while the dots stay', async () => {
    client.getBoardProxy.mockResolvedValue({
      proxy: { url: 'http://ada@proxy.lan:3128', noProxy: '', hasPassword: true },
    });
    client.saveBoardProxy.mockResolvedValue({
      proxy: { url: 'http://ada@other.lan:8080', noProxy: '', hasPassword: true },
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
    });
    client.clearBoardProxy.mockResolvedValue({ proxy: null });
    render(<ProxySetting />);
    await urlField();
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(client.clearBoardProxy).toHaveBeenCalled();
    expect(((await urlField()) as HTMLInputElement).value).toBe('');
  });

  it('shows the refusal of the server next to the fields', async () => {
    client.getBoardProxy.mockResolvedValue({ proxy: null });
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
    client.getBoardProxy.mockResolvedValue({ proxy: null });
    render(<ProxySetting />);
    await urlField();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });
});
