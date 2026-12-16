import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TelegramStatus } from '@tracker/core/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const telegram = vi.hoisted(() => ({
  getTelegramStatus: vi.fn(),
  signInToTelegram: vi.fn(),
  sendTelegramCode: vi.fn(),
  sendTelegramPassword: vi.fn(),
  disconnectTelegram: vi.fn(),
  setTelegramEnabled: vi.fn(),
  cancelTelegramSignIn: vi.fn(),
  getTelegramInstructions: vi.fn(),
  saveTelegramInstructions: vi.fn(),
  getBotProfile: vi.fn(),
  saveBotProfile: vi.fn(),
  uploadBotAvatar: vi.fn(),
  removeBotAvatar: vi.fn(),
  fetchBotAvatar: vi.fn(),
  disconnectSessionTelegram: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => telegram);

const { TelegramSetting } = await import('../src/components/TelegramSetting.tsx');
const { statusRetryMs } = await import('../src/workbench/use-retried-load.ts');

const allInstalled = { plugin: true, bun: true };
const account = { userId: '777000123', username: 'ada', phone: '15550001111' };

function status(
  state: TelegramStatus['state'],
  overrides: Partial<TelegramStatus> = {},
): TelegramStatus {
  return {
    state,
    enabled: true,
    account: state === 'signed-in' || state === 'session-expired' ? account : null,
    prerequisites: allInstalled,
    viewer: 'local',
    sessionBots: [],
    ...overrides,
  };
}

describe('TelegramSetting', () => {
  beforeEach(() => {
    for (const mock of Object.values(telegram)) mock.mockReset();
    telegram.getTelegramInstructions.mockResolvedValue('');
    telegram.getBotProfile.mockReturnValue(new Promise(() => undefined));
  });

  afterEach(() => {
    vi.useRealTimers();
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
    expect(screen.queryByText('Takes effect the next time the session starts.')).toBeNull();
    expect(field.hasAttribute('aria-describedby')).toBe(false);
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

  it('shows the code is being sent, ignores more clicks, and shows why it failed', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('signed-out'));
    let refuse: (error: Error) => void = () => undefined;
    telegram.signInToTelegram.mockReturnValue(
      new Promise((_resolve, reject) => {
        refuse = reject;
      }),
    );
    render(<TelegramSetting />);
    await userEvent.type(await screen.findByLabelText('api_id'), '12345');
    await userEvent.type(screen.getByLabelText('api_hash'), 'abc123hash');
    await userEvent.type(screen.getByLabelText('Phone number'), '+15550001111');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    const busy = await screen.findByRole('button', { name: 'Sending code…' });
    expect(busy).toHaveProperty('disabled', true);
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(busy.querySelector('.indicator-spinner')).not.toBeNull();
    await userEvent.click(busy);
    await userEvent.type(screen.getByLabelText('Phone number'), '{Enter}');
    expect(telegram.signInToTelegram).toHaveBeenCalledTimes(1);
    const message =
      'Could not reach Telegram directly. This network may block Telegram; set a proxy in Settings > Network > Proxy.';
    await act(async () => {
      refuse(new Error(message));
      await Promise.resolve();
    });
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    const again = screen.getByRole('button', { name: 'Send code' });
    expect(again).toHaveProperty('disabled', false);
    expect(again.hasAttribute('aria-busy')).toBe(false);
  });

  it('shows the code or password is being checked and ignores more clicks until it ends', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('awaiting-code'));
    let answer: (next: TelegramStatus) => void = () => undefined;
    telegram.sendTelegramCode.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<TelegramSetting />);
    await userEvent.type(await screen.findByLabelText('Login code'), '24680');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const busy = await screen.findByRole('button', { name: 'Signing in…' });
    expect(busy).toHaveProperty('disabled', true);
    expect(busy.querySelector('.indicator-spinner')).not.toBeNull();
    await userEvent.click(busy);
    await userEvent.type(screen.getByLabelText('Login code'), '{Enter}');
    expect(telegram.sendTelegramCode).toHaveBeenCalledTimes(1);
    await act(async () => {
      answer(status('awaiting-password'));
      await Promise.resolve();
    });
    expect(await screen.findByLabelText('Two-step password')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveProperty('disabled', false);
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

  it('switches the session bots off and on without signing out', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('signed-in'));
    telegram.setTelegramEnabled.mockResolvedValue(status('signed-in', { enabled: false }));
    render(<TelegramSetting />);
    const account = await screen.findByRole('region', { name: 'Telegram account' });
    const toggle = within(account).getByRole('switch', { name: 'Telegram' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(toggle);
    expect(telegram.setTelegramEnabled).toHaveBeenCalledWith(false);
    expect(await screen.findByText('Off')).toBeDefined();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(within(account).getByText(/^Signed in as @ada/)).toBeDefined();
    expect(telegram.disconnectTelegram).not.toHaveBeenCalled();
  });

  it('shows a paired device no switch', async () => {
    telegram.getTelegramStatus.mockResolvedValue(
      status('signed-in', { viewer: 'remote', enabled: false }),
    );
    render(<TelegramSetting />);
    expect(await screen.findByText('Off')).toBeDefined();
    expect(screen.queryByRole('switch')).toBeNull();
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
    expect(await screen.findByText('Telegram signed this board out')).toBeDefined();
    expect(screen.getAllByText(/signed this board out/)).toHaveLength(1);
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

  it('lists each missing prerequisite as a step after signing in, with how to install it', async () => {
    telegram.getTelegramStatus.mockResolvedValue(
      status('signed-out', { prerequisites: { plugin: false, bun: false } }),
    );
    render(<TelegramSetting />);
    const checklist = await screen.findByRole('region', { name: 'To get it working' });
    expect(
      within(checklist)
        .getAllByRole('listitem')
        .map((step) => step.querySelector('.remote-step-label')?.textContent),
    ).toEqual([
      'Sign in to Telegram, to do now',
      'Install the Telegram plugin, later',
      'Install Bun, later',
    ]);
    expect(
      within(checklist).getByText('/plugin install telegram@claude-plugins-official'),
    ).toBeDefined();
    expect(within(checklist).getByRole('link', { name: 'bun.sh' }).getAttribute('href')).toBe(
      'https://bun.sh',
    );
  });

  it('marks an installed prerequisite done without telling how to install it', async () => {
    telegram.getTelegramStatus.mockResolvedValue(
      status('signed-out', { prerequisites: { plugin: true, bun: false } }),
    );
    render(<TelegramSetting />);
    const checklist = await screen.findByRole('region', { name: 'To get it working' });
    expect(within(checklist).getByText(', done').parentElement?.textContent).toBe(
      'Install the Telegram plugin, done',
    );
    expect(within(checklist).queryByText(/plugin install/)).toBeNull();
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
    expect(await screen.findByText('Not signed in to Telegram')).toBeDefined();
    expect(
      screen.getByText("Sign in or disconnect Telegram on the board's own machine"),
    ).toBeDefined();
    expect(screen.queryByLabelText('api_id')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send code' })).toBeNull();
  });

  it('shows a paired device no code field or Start over while the board waits for the code', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('awaiting-code', { viewer: 'remote' }));
    render(<TelegramSetting />);
    expect(
      await screen.findByText('Telegram sent a login code to your Telegram app'),
    ).toBeDefined();
    expect(
      screen.getByText("Sign in or disconnect Telegram on the board's own machine"),
    ).toBeDefined();
    expect(screen.queryByLabelText('Login code')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull();
  });

  it('shows a paired device an expired session without Sign in again or Disconnect', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('session-expired', { viewer: 'remote' }));
    render(<TelegramSetting />);
    expect(await screen.findByText('Telegram signed this board out')).toBeDefined();
    expect(screen.getAllByText(/signed this board out/)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Sign in again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull();
  });

  it('calls a status that could not be loaded a problem and tries again on its own', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    telegram.getTelegramStatus
      .mockRejectedValueOnce(new Error('The server answered 500'))
      .mockResolvedValue(status('signed-out'));
    render(<TelegramSetting />);
    expect(
      await screen.findByText('Could not load the status: The server answered 500. Trying again…'),
    ).toBeDefined();
    expect(screen.getByText('Problem')).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(statusRetryMs);
    });
    expect(screen.getByText('Not signed in to Telegram')).toBeDefined();
    expect(telegram.getTelegramStatus).toHaveBeenCalledTimes(2);
  });

  it('shows why Check again failed', async () => {
    telegram.getTelegramStatus
      .mockResolvedValueOnce(status('signed-in', { prerequisites: { plugin: true, bun: false } }))
      .mockRejectedValue(new Error('The board is not reachable'));
    render(<TelegramSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Check again' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The board is not reachable');
  });

  it('says it is on and lists the bot of each session with a link to it', async () => {
    telegram.getTelegramStatus.mockResolvedValue(
      status('signed-in', {
        account: { ...account, phone: null },
        sessionBots: [
          {
            sessionId: 'a1b2c3d4-0000',
            sessionTitle: 'Fix the login',
            username: 'trk_1_bot',
            sessionState: 'working',
          },
          {
            sessionId: 'c1b2c3d4-0000',
            sessionTitle: 'Wait for limits',
            username: 'trk_3_bot',
            sessionState: 'paused',
          },
          {
            sessionId: 'b1b2c3d4-0000',
            sessionTitle: null,
            username: 'trk_2_bot',
            sessionState: 'ended',
          },
        ],
      }),
    );
    render(<TelegramSetting />);
    expect(await screen.findByText('Signed in as @ada · 1 session bot running')).toBeDefined();
    expect(screen.getByText('On')).toBeDefined();
    expect(screen.queryByRole('region', { name: 'To get it working' })).toBeNull();
    const accountBlock = screen.getByRole('region', { name: 'Telegram account' });
    expect(
      within(accountBlock).getByRole('button', { name: 'Disconnect' }).closest('.row')?.textContent,
    ).toContain('Signed in as @ada');
    expect(accountBlock.classList.contains('remote-block-accented')).toBe(true);
    for (const name of ['Reply instructions', 'Bot profile']) {
      expect(screen.getByRole('region', { name }).classList.contains('remote-block')).toBe(true);
    }
    const bots = screen.getByRole('region', { name: 'Session bots' });
    expect(
      within(bots)
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual([
      'Fix the loginRunningBot@trk_1_botSession IDa1b2c3d4',
      'Wait for limitsPausedBot@trk_3_botSession IDc1b2c3d4',
      'Session b1b2c3d4StoppedBot@trk_2_botSession IDb1b2c3d4',
    ]);
    expect(bots.previousElementSibling?.contains(accountBlock)).toBe(true);
    expect(bots.closest('.panel-page')?.firstElementChild?.contains(bots)).toBe(false);
    const disconnect = within(bots).getByRole('button', { name: 'Disconnect @trk_1_bot' });
    expect(disconnect.closest('li')?.firstElementChild?.contains(disconnect)).toBe(true);
    const stopped = within(bots).getByText('1 ended session still holds a bot');
    expect(stopped.closest('details')?.open).toBe(false);
    expect(
      within(bots).getByRole('link', { name: 'Open @trk_1_bot in Telegram' }).getAttribute('href'),
    ).toBe('https://t.me/trk_1_bot');
  });

  it('marks each session bot with the shared status indicator and explains nothing under the list', async () => {
    telegram.getTelegramStatus.mockResolvedValue(
      status('signed-in', {
        sessionBots: [
          {
            sessionId: 'a1b2c3d4-0000',
            sessionTitle: 'Fix the login',
            username: 'trk_1_bot',
            sessionState: 'working',
          },
          {
            sessionId: 'c1b2c3d4-0000',
            sessionTitle: 'Wait for limits',
            username: 'trk_3_bot',
            sessionState: 'paused',
          },
          {
            sessionId: 'b1b2c3d4-0000',
            sessionTitle: null,
            username: 'trk_2_bot',
            sessionState: 'ended',
          },
        ],
      }),
    );
    render(<TelegramSetting />);
    const bots = await screen.findByRole('region', { name: 'Session bots' });
    expect(
      within(bots)
        .getAllByRole('listitem')
        .map((row) => {
          const indicator = row.querySelector('.status-indicator');
          return [indicator?.textContent, indicator?.getAttribute('data-tone')];
        }),
    ).toEqual([
      ['Running', 'on'],
      ['Paused', 'pending'],
      ['Stopped', 'off'],
    ]);
    expect(bots.querySelector('.page-panel-body > p.muted')).toBeNull();
    expect(screen.queryByText(/Sessions started from the board get a bot/)).toBeNull();
  });

  it('asks for the login code and the two-step password by their labels alone', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('awaiting-code'));
    const { unmount } = render(<TelegramSetting />);
    expect(await screen.findByLabelText('Login code')).toBeDefined();
    expect(screen.queryByText('Telegram sent a login code to your Telegram app.')).toBeNull();
    unmount();
    telegram.getTelegramStatus.mockResolvedValue(status('awaiting-password'));
    render(<TelegramSetting />);
    expect(await screen.findByLabelText('Two-step password')).toBeDefined();
    expect(screen.queryByText('This account has a two-step verification password.')).toBeNull();
  });

  it('disconnects the bot of a running session after asking, and shows the list again', async () => {
    const withBot = status('signed-in', {
      sessionBots: [
        { sessionId: 's1', sessionTitle: 'Fix', username: 'trk_1_bot', sessionState: 'idle' },
      ],
    });
    telegram.getTelegramStatus
      .mockResolvedValueOnce(withBot)
      .mockResolvedValue(status('signed-in'));
    telegram.disconnectSessionTelegram.mockResolvedValue({ sessionId: 's1' });
    render(<TelegramSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect @trk_1_bot' }));
    expect(screen.getByText('This restarts the session. Continue?')).toBeDefined();
    expect(telegram.disconnectSessionTelegram).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(telegram.disconnectSessionTelegram).toHaveBeenCalledWith('s1');
    expect(await screen.findByText('No session has a bot yet.')).toBeDefined();
  });

  it('calls a board Telegram signed out a problem and offers to sign in again in the step', async () => {
    telegram.getTelegramStatus.mockResolvedValue(status('session-expired'));
    const onHealth = vi.fn();
    render(<TelegramSetting onHealth={onHealth} />);
    const checklist = await screen.findByRole('region', { name: 'To get it working' });
    expect(screen.getByText('Problem')).toBeDefined();
    expect(within(checklist).getByRole('button', { name: 'Sign in again' })).toBeDefined();
    expect(onHealth).toHaveBeenLastCalledWith({
      tone: 'problem',
      word: 'Problem',
      fact: 'Telegram signed this board out',
    });
  });

  it('checks again for a prerequisite installed while signed in', async () => {
    telegram.getTelegramStatus
      .mockResolvedValueOnce(status('signed-in', { prerequisites: { plugin: true, bun: false } }))
      .mockResolvedValue(status('signed-in'));
    render(<TelegramSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Check again' }));
    expect(await screen.findByText('Signed in as @ada · no session bot running')).toBeDefined();
    expect(screen.queryByRole('region', { name: 'To get it working' })).toBeNull();
  });
});
