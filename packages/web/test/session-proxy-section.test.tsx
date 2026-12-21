import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionProxy } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getSessionProxy: vi.fn(),
  saveSessionProxy: vi.fn(),
  restartWithNewProxy: vi.fn(),
  checkProxy: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { ApiError } =
  await vi.importActual<typeof import('../src/api/client.ts')>('../src/api/client.ts');
const { SessionProxySection } = await import('../src/components/SessionProxySection.tsx');

const boardDefault = { url: 'http://proxy.lan:3128', noProxy: '', hasPassword: false };

function sessionProxy(proxy: Partial<SessionProxy>): SessionProxy {
  return {
    kind: 'board-default',
    custom: null,
    boardDefault: null,
    running: false,
    status: null,
    ...proxy,
  };
}

const section = () => screen.findByRole('region', { name: 'Proxy' });

describe('SessionProxySection', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
  });

  it('names the board default proxy, or none, on the board default choice', async () => {
    client.getSessionProxy.mockResolvedValue(sessionProxy({ boardDefault }));
    const { unmount } = render(<SessionProxySection sessionId="s1" />);
    const choice = within(await section()).getByRole('option', {
      name: 'Board default (http://proxy.lan:3128)',
    });
    expect((choice as HTMLOptionElement).selected).toBe(true);
    unmount();
    client.getSessionProxy.mockResolvedValue(sessionProxy({}));
    render(<SessionProxySection sessionId="s1" />);
    expect(
      within(await section()).getByRole('option', { name: 'Board default (none)' }),
    ).toBeDefined();
  });

  it('turns the proxy off for a stopped session without offering a restart', async () => {
    client.getSessionProxy.mockResolvedValue(sessionProxy({ boardDefault }));
    client.saveSessionProxy.mockResolvedValue(sessionProxy({ kind: 'off', boardDefault }));
    render(<SessionProxySection sessionId="s1" />);
    await userEvent.selectOptions(
      within(await section()).getByRole('combobox', { name: 'Proxy of this session' }),
      'off',
    );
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

  it('asks for a restart when the running process does not use the saved choice, and restarts it', async () => {
    const active = { effective: { url: 'http://proxy.lan:3128' }, matchesSaved: true };
    client.getSessionProxy.mockResolvedValueOnce(sessionProxy({ running: true, status: active }));
    client.saveSessionProxy.mockResolvedValue(
      sessionProxy({
        kind: 'off',
        running: true,
        status: { effective: { url: 'http://proxy.lan:3128' }, matchesSaved: false },
      }),
    );
    client.restartWithNewProxy.mockResolvedValue({ target: 'tabline-1', sessionId: 's1' });
    client.getSessionProxy.mockResolvedValueOnce(
      sessionProxy({ kind: 'off', running: true, status: { effective: null, matchesSaved: true } }),
    );
    render(<SessionProxySection sessionId="s1" />);
    expect(await within(await section()).findByText('Active: http://proxy.lan:3128')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
    await userEvent.selectOptions(
      within(await section()).getByRole('combobox', { name: 'Proxy of this session' }),
      'off',
    );
    expect(await screen.findByText('Applies after restart')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    expect(client.restartWithNewProxy).toHaveBeenCalledWith('s1');
    expect(await screen.findByText('No proxy')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
  });

  it('offers a restart on load when the running process uses another proxy', async () => {
    client.getSessionProxy.mockResolvedValue(
      sessionProxy({
        kind: 'off',
        running: true,
        status: { effective: { url: 'http://corp.lan:8080' }, matchesSaved: false },
      }),
    );
    render(<SessionProxySection sessionId="s1" />);
    expect(await within(await section()).findByText('Applies after restart')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Restart now' })).toBeDefined();
  });

  it('says nothing about the running proxy when the session is not running', async () => {
    client.getSessionProxy.mockResolvedValue(sessionProxy({ boardDefault }));
    render(<SessionProxySection sessionId="s1" />);
    await section();
    expect(screen.queryByText(/^Active:/)).toBeNull();
    expect(screen.queryByText('No proxy')).toBeNull();
    expect(screen.queryByText('Applies after restart')).toBeNull();
  });

  it('checks its own proxy as typed, with the stored password while the dots stay', async () => {
    client.getSessionProxy.mockResolvedValue(
      sessionProxy({
        kind: 'custom',
        custom: { url: 'http://ada@other.lan:8080', noProxy: '', hasPassword: true },
      }),
    );
    let answerCheck: (check: unknown) => void = () => undefined;
    client.checkProxy.mockReturnValue(
      new Promise((resolve) => {
        answerCheck = resolve;
      }),
    );
    render(<SessionProxySection sessionId="s1" />);
    await userEvent.click(within(await section()).getByRole('button', { name: 'Check' }));
    expect(client.checkProxy).toHaveBeenCalledWith({
      url: 'http://ada@other.lan:8080',
      noProxy: '',
      keepPassword: true,
      sessionId: 's1',
    });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Check' }).disabled).toBe(true);
    expect(screen.getByText('Checking…')).toBeDefined();
    answerCheck({
      outcome: 'network-refused',
      message:
        'Anthropic refuses this network (403). Use a proxy that exits in a supported country',
    });
    expect(
      await screen.findByText(
        'Anthropic refuses this network (403). Use a proxy that exits in a supported country',
      ),
    ).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Check' }).disabled).toBe(false);
  });

  it('checks the board default proxy while the session follows it', async () => {
    client.getSessionProxy.mockResolvedValue(
      sessionProxy({
        boardDefault: { url: 'http://ada@proxy.lan:3128', noProxy: 'localhost', hasPassword: true },
      }),
    );
    client.checkProxy.mockResolvedValue({
      outcome: 'reachable',
      message: 'Anthropic reachable through this proxy',
    });
    render(<SessionProxySection sessionId="s1" />);
    await userEvent.click(within(await section()).getByRole('button', { name: 'Check' }));
    expect(client.checkProxy).toHaveBeenCalledWith({
      url: 'http://ada@proxy.lan:3128',
      noProxy: 'localhost',
      keepPassword: true,
    });
    expect(await screen.findByText('Anthropic reachable through this proxy')).toBeDefined();
  });

  it('offers no check when the proxy is off or the board default is none', async () => {
    client.getSessionProxy.mockResolvedValue(sessionProxy({}));
    const { unmount } = render(<SessionProxySection sessionId="s1" />);
    await section();
    expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
    unmount();
    client.getSessionProxy.mockResolvedValue(sessionProxy({ kind: 'off', boardDefault }));
    render(<SessionProxySection sessionId="s1" />);
    await section();
    expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
  });

  it('shows the refusal of the server in the section', async () => {
    client.getSessionProxy.mockResolvedValue(sessionProxy({}));
    client.saveSessionProxy.mockRejectedValue(
      new ApiError(400, 'SOCKS proxies are not supported by Claude Code, use an HTTP proxy'),
    );
    render(<SessionProxySection sessionId="s1" />);
    await userEvent.selectOptions(
      within(await section()).getByRole('combobox', { name: 'Proxy of this session' }),
      'custom',
    );
    expect(client.saveSessionProxy).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole('textbox', { name: 'Proxy URL' }), 'socks5://p:1080');
    await userEvent.click(screen.getByRole('button', { name: 'Save proxy' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'SOCKS proxies are not supported by Claude Code, use an HTTP proxy',
    );
  });

  it('keeps Check disabled while the custom proxy is being saved', async () => {
    client.getSessionProxy.mockResolvedValue(
      sessionProxy({
        kind: 'custom',
        custom: { url: 'http://other.lan:8080', noProxy: '', hasPassword: false },
      }),
    );
    client.saveSessionProxy.mockReturnValue(new Promise(() => undefined));
    render(<SessionProxySection sessionId="s1" />);
    const check = within(await section()).getByRole<HTMLButtonElement>('button', {
      name: 'Check',
    });
    expect(check.disabled).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Save proxy' }));
    expect(check.disabled).toBe(true);
  });

  it.each(['Proxy URL', 'No proxy for (optional)'])(
    'drops the check result when %s is edited',
    async (name) => {
      client.getSessionProxy.mockResolvedValue(
        sessionProxy({
          kind: 'custom',
          custom: { url: 'http://other.lan:8080', noProxy: '', hasPassword: false },
        }),
      );
      client.checkProxy.mockResolvedValue({ outcome: 'reachable', message: 'Anthropic reachable' });
      render(<SessionProxySection sessionId="s1" />);
      await userEvent.click(within(await section()).getByRole('button', { name: 'Check' }));
      expect(await screen.findByText('Anthropic reachable')).toBeDefined();
      await userEvent.type(screen.getByRole('textbox', { name }), 'x');
      expect(screen.queryByText('Anthropic reachable')).toBeNull();
    },
  );
});
