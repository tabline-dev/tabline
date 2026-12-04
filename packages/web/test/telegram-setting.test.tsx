import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TelegramStatus } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const telegram = vi.hoisted(() => ({
  getTelegramStatus: vi.fn(),
  signInToTelegram: vi.fn(),
  sendTelegramCode: vi.fn(),
  sendTelegramPassword: vi.fn(),
  disconnectTelegram: vi.fn(),
  cancelTelegramSignIn: vi.fn(),
  getTelegramInstructions: vi.fn(),
  saveTelegramInstructions: vi.fn(),
  getBotProfile: vi.fn(),
  saveBotProfile: vi.fn(),
  uploadBotAvatar: vi.fn(),
  removeBotAvatar: vi.fn(),
  fetchBotAvatar: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => telegram);

const { TelegramSetting } = await import('../src/components/TelegramSetting.tsx');

const allInstalled = { plugin: true, bun: true };
const account = { userId: '777000123', username: 'ada', phone: '15550001111' };

function status(
  state: TelegramStatus['state'],
  overrides: Partial<TelegramStatus> = {},
): TelegramStatus {
  return {
    state,
    account: state === 'signed-in' || state === 'session-expired' ? account : null,
    prerequisites: allInstalled,
    viewer: 'local',
    ...overrides,
  };
}

describe('TelegramSetting', () => {
  beforeEach(() => {
    for (const mock of Object.values(telegram)) mock.mockReset();
    telegram.getTelegramInstructions.mockResolvedValue('');
    telegram.getBotProfile.mockReturnValue(new Promise(() => undefined));
  });

  it('saves the reply instructions for every session while signed in', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('signed-in'));
    telegram.getTelegramInstructions.mockResolvedValue('Answer briefly.');
    telegram.saveTelegramInstructions.mockResolvedValue('Answer in Russian.');
    render(<TelegramSetting />);
    const field = await screen.findByLabelText<HTMLTextAreaElement>(
      'Reply instructions for every session',
    );
    expect(field.value).toBe('Answer briefly.');
    expect(screen.getByText('Takes effect the next time the session starts.')).toBeDefined();
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveProperty('disabled', true);
    await userEvent.clear(field);
    await userEvent.type(field, 'Answer in Russian.');
    await userEvent.click(save);
    expect(telegram.saveTelegramInstructions).toHaveBeenCalledWith('Answer in Russian.');
    expect(field.value).toBe('Answer in Russian.');
  });

  it('shows no reply instructions while signed out', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('signed-out'));
    render(<TelegramSetting />);
    await screen.findByLabelText('api_id');
    expect(screen.queryByLabelText('Reply instructions for every session')).toBeNull();
  });

  it('signs in with api id, api hash and phone, then the code', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('signed-out'));
    telegram.signInToTelegram.mockResolvedValue(status('awaiting-code'));
    telegram.sendTelegramCode.mockResolvedValue(status('signed-in'));
    render(<TelegramSetting />);
    await userEvent.type(await screen.findByLabelText('api_id'), '12345');
    await userEvent.type(screen.getByLabelText('api_hash'), 'abc123hash');
    await userEvent.type(screen.getByLabelText('Phone number'), '+15550001111');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(telegram.signInToTelegram).toHaveBeenCalledWith({
      apiId: 12345,
      apiHash: 'abc123hash',
      phone: '+15550001111',
    });
    await userEvent.type(await screen.findByLabelText('Login code'), '24680');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(telegram.sendTelegramCode).toHaveBeenCalledWith('24680');
    expect(await screen.findByText('Signed in as @ada (+15550001111)')).toBeDefined();
  });

  it('asks for the two-step password in a hidden field', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('awaiting-password'));
    telegram.sendTelegramPassword.mockResolvedValue(status('signed-in'));
    render(<TelegramSetting />);
    const password = await screen.findByLabelText<HTMLInputElement>('Two-step password');
    expect(password.type).toBe('password');
    await userEvent.type(password, 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(telegram.sendTelegramPassword).toHaveBeenCalledWith('correct horse');
    expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeDefined();
  });

  it('shows the error under the field and keeps the form for another try', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('awaiting-code'));
    telegram.sendTelegramCode.mockRejectedValue(
      new Error('The code is wrong. Check it and try again.'),
    );
    render(<TelegramSetting />);
    await userEvent.type(await screen.findByLabelText('Login code'), '11111');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The code is wrong. Check it and try again.',
    );
    expect(screen.getByLabelText('Login code')).toBeDefined();
  });

  it('refuses an api_id that is not a number before asking the server', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('signed-out'));
    render(<TelegramSetting />);
    await userEvent.type(await screen.findByLabelText('api_id'), 'abc');
    await userEvent.type(screen.getByLabelText('api_hash'), 'hash');
    await userEvent.type(screen.getByLabelText('Phone number'), '+1555');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/api_id/);
    expect(telegram.signInToTelegram).not.toHaveBeenCalled();
  });

  it('disconnects a signed-in account', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('signed-in'));
    telegram.disconnectTelegram.mockResolvedValue(status('signed-out'));
    render(<TelegramSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    expect(telegram.disconnectTelegram).toHaveBeenCalled();
    expect(await screen.findByLabelText('api_id')).toBeDefined();
  });

  it('names an account without a username by its id', async () => {
    telegram.getTelegramStatus.mockResolvedValue(
      status('signed-in', { account: { userId: '42', username: null, phone: null } }),
    );
    render(<TelegramSetting />);
    expect(await screen.findByText('Signed in as user 42')).toBeDefined();
  });

  it('offers to sign in again when Telegram signed the board out', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('session-expired'));
    render(<TelegramSetting />);
    expect(await screen.findByText('Telegram signed this board out.')).toBeDefined();
    expect(screen.queryByLabelText('api_id')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(screen.getByLabelText('api_id')).toBeDefined();
  });

  it('lets the user start over while Telegram waits for the code', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('awaiting-code'));
    telegram.cancelTelegramSignIn.mockResolvedValue(status('signed-out'));
    render(<TelegramSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start over' }));
    expect(await screen.findByLabelText('api_id')).toBeDefined();
    expect(telegram.cancelTelegramSignIn).toHaveBeenCalled();
    expect(telegram.disconnectTelegram).not.toHaveBeenCalled();
  });

  it('names each missing prerequisite on its own line', async () => {
    telegram.getTelegramStatus.mockResolvedValue(
      status('signed-out', { prerequisites: { plugin: false, bun: false } }),
    );
    render(<TelegramSetting />);
    expect(
      await screen.findByText(
        'Install the Telegram plugin: /plugin install telegram@claude-plugins-official',
      ),
    ).toBeDefined();
    expect(screen.getByText('Install Bun: https://bun.sh')).toBeDefined();
  });

  it('says nothing about prerequisites that are installed', async () => {
    telegram.getTelegramStatus.mockResolvedValue(
      status('signed-out', { prerequisites: { plugin: true, bun: false } }),
    );
    render(<TelegramSetting />);
    expect(await screen.findByText('Install Bun: https://bun.sh')).toBeDefined();
    expect(screen.queryByText(/Install the Telegram plugin/)).toBeNull();
  });

  it('shows a paired device the account read-only and sends it to the board machine to sign in or out', async () => {
    telegram.getTelegramStatus.mockResolvedValue(
      status('signed-in', { account: { ...account, phone: null }, viewer: 'remote' }),
    );
    render(<TelegramSetting />);
    expect(await screen.findByText('Signed in as @ada')).toBeDefined();
    expect(
      screen.getByText("Sign in or disconnect Telegram on the board's own machine"),
    ).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull();
    expect(await screen.findByLabelText('Reply instructions for every session')).toBeDefined();
  });

  it('shows a paired device no sign-in form while the board is signed out', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('signed-out', { viewer: 'remote' }));
    render(<TelegramSetting />);
    expect(await screen.findByText('Not signed in.')).toBeDefined();
    expect(
      screen.getByText("Sign in or disconnect Telegram on the board's own machine"),
    ).toBeDefined();
    expect(screen.queryByLabelText('api_id')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send code' })).toBeNull();
  });

  it('shows a paired device no code field or Start over while the board waits for the code', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('awaiting-code', { viewer: 'remote' }));
    render(<TelegramSetting />);
    expect(await screen.findByText('Signing in: Telegram waits for the login code.')).toBeDefined();
    expect(screen.queryByLabelText('Login code')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull();
  });

  it('shows a paired device an expired session without Sign in again or Disconnect', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('session-expired', { viewer: 'remote' }));
    render(<TelegramSetting />);
    expect(await screen.findByText('Telegram signed this board out.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Sign in again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull();
  });

  it('shows why the status could not be loaded', async () => {
    telegram.getTelegramStatus.mockRejectedValue(new Error('The server answered 500'));
    render(<TelegramSetting />);
    expect((await screen.findByRole('alert')).textContent).toBe('The server answered 500');
  });
});
