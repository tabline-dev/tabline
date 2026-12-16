import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionTelegram, TelegramState } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getTelegramStatus: vi.fn(),
  getSessionTelegram: vi.fn(),
  disconnectSessionTelegram: vi.fn(),
  saveSessionTelegramInstructions: vi.fn(),
  listSessionTelegramBots: vi.fn(),
  createSessionTelegramBot: vi.fn(),
  chooseSessionTelegramBot: vi.fn(),
  restartToApplyTelegramInstructions: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { SessionTelegramSection } = await import('../src/components/SessionTelegramSection.tsx');

function accountIs(state: TelegramState, enabled = true): void {
  client.getTelegramStatus.mockResolvedValue({
    state,
    account: null,
    enabled,
    prerequisites: { plugin: true, bun: true },
    viewer: 'local',
  });
}

function sessionHas(telegram: Partial<SessionTelegram>): void {
  client.getSessionTelegram.mockResolvedValue({
    bot: null,
    ownBot: false,
    declined: false,
    connectable: true,
    outsideBoard: false,
    instructions: null,
    instructionsApplyAfterRestart: false,
    ...telegram,
  });
}

function savingAnswers(telegram: Partial<SessionTelegram>): void {
  client.saveSessionTelegramInstructions.mockResolvedValue({
    bot: { username: 'trk_00000001_bot' },
    ownBot: false,
    declined: false,
    connectable: false,
    outsideBoard: false,
    instructions: 'Report only when done.',
    instructionsApplyAfterRestart: false,
    ...telegram,
  });
}

async function saveOwnInstructions(): Promise<void> {
  await userEvent.click(await screen.findByRole('switch', { name: 'Default reply instructions' }));
  await userEvent.type(
    screen.getByLabelText('Instructions for this session'),
    'Report only when done.',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
}

const section = () => screen.findByRole('region', { name: 'Telegram' });

describe('SessionTelegramSection', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    accountIs('signed-in');
  });

  it('asks to sign in when the account is signed out', async () => {
    accountIs('signed-out');
    sessionHas({});
    render(<SessionTelegramSection sessionId="s1" />);
    const hint = within(await section()).getByText(/^Sign in to Telegram on the/);
    expect(hint.textContent).toBe('Sign in to Telegram on the Remote tab to give sessions bots');
    expect(within(hint).getByRole('link', { name: 'Remote tab' }).getAttribute('href')).toBe(
      '#remote/telegram',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says a session uses its own bot and offers to choose a board bot instead', async () => {
    sessionHas({ ownBot: true, connectable: false });
    client.listSessionTelegramBots.mockResolvedValue({ bots: [] });
    render(<SessionTelegramSection sessionId="s1" />);
    expect(
      within(await section()).getByText('Uses your own Telegram bot (~/.claude/channels/telegram)'),
    ).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Connect bot' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Choose bot' }));
    expect(screen.getByRole('dialog', { name: 'Choose a bot' })).toBeDefined();
  });

  it('says Telegram is off and offers only to disconnect the bot a session still has', async () => {
    accountIs('signed-in', false);
    sessionHas({ bot: { username: 'trk_1_bot' }, connectable: false });
    render(<SessionTelegramSection sessionId="s1" />);
    const hint = within(await section()).getByText(/^Telegram is off/);
    expect(hint.textContent).toBe(
      'Telegram is off. Turn it on on the Remote tab to give sessions bots',
    );
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Disconnect bot',
    ]);
  });

  it('says a session uses its own bot and asks to sign in while the account is signed out', async () => {
    accountIs('signed-out');
    sessionHas({ ownBot: true, connectable: false });
    render(<SessionTelegramSection sessionId="s1" />);
    const telegram = await section();
    expect(
      within(telegram).getByText('Uses your own Telegram bot (~/.claude/channels/telegram)'),
    ).toBeDefined();
    expect(within(telegram).getByText(/^Sign in to Telegram on the/)).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('switches a session from its own bot to a board bot after confirming', async () => {
    sessionHas({ ownBot: true, connectable: false });
    client.listSessionTelegramBots.mockResolvedValue({
      bots: [
        { username: 'trk_00000002_bot', name: 'Claude Code session', holder: { kind: 'free' } },
      ],
    });
    client.chooseSessionTelegramBot.mockResolvedValue({ target: 'trk-1', sessionId: 's1' });
    render(<SessionTelegramSection sessionId="s1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Choose bot' }));
    await userEvent.click(await screen.findByRole('button', { name: /@trk_00000002_bot/ }));
    expect(
      screen.getByText(
        'The session restarts and uses @trk_00000002_bot instead of your own bot (~/.claude/channels/telegram). Your own bot stays as it is.',
      ),
    ).toBeDefined();
    sessionHas({ bot: { username: 'trk_00000002_bot' } });
    await userEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(client.chooseSessionTelegramBot).toHaveBeenCalledWith('s1', 'trk_00000002_bot', null);
    expect(await screen.findByRole('link', { name: '@trk_00000002_bot' })).toBeDefined();
    expect(
      screen.queryByText('Uses your own Telegram bot (~/.claude/channels/telegram)'),
    ).toBeNull();
  });

  it('links the bot of the session to its Telegram page', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' } });
    render(<SessionTelegramSection sessionId="s1" />);
    const link = await screen.findByRole('link', { name: '@trk_00000001_bot' });
    expect(link.getAttribute('href')).toBe('https://t.me/trk_00000001_bot');
    expect(screen.getByRole('button', { name: 'Disconnect bot' })).toBeDefined();
  });

  it('offers only Choose bot while no bot is bound', async () => {
    sessionHas({});
    render(<SessionTelegramSection sessionId="s1" />);
    expect(within(await section()).getByText('No bot')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Choose bot' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Connect bot' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Disconnect bot' })).toBeNull();
  });

  it('does not disconnect when the restart is cancelled', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' } });
    render(<SessionTelegramSection sessionId="s1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect bot' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('This restarts the session. Continue?')).toBeNull();
    expect(client.disconnectSessionTelegram).not.toHaveBeenCalled();
  });

  it('disconnects the bot after confirming the restart', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' } });
    client.disconnectSessionTelegram.mockResolvedValue({ target: 'trk-1', sessionId: 's1' });
    render(<SessionTelegramSection sessionId="s1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect bot' }));
    sessionHas({});
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(client.disconnectSessionTelegram).toHaveBeenCalledWith('s1');
    expect(await screen.findByText('No bot')).toBeDefined();
  });

  it('shows why a restart failed', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' } });
    client.disconnectSessionTelegram.mockRejectedValue(new Error('Claude Code did not exit'));
    render(<SessionTelegramSection sessionId="s1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect bot' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Claude Code did not exit');
  });

  it('uses the default instructions until the session gets its own', async () => {
    sessionHas({});
    client.saveSessionTelegramInstructions.mockResolvedValue({
      bot: null,
      ownBot: false,
      declined: false,
      connectable: true,
      outsideBoard: false,
      instructions: 'Report only when done.',
    });
    render(<SessionTelegramSection sessionId="s1" />);
    const useDefault = await screen.findByRole('switch', { name: 'Default reply instructions' });
    expect(useDefault.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByLabelText('Instructions for this session')).toBeNull();
    const source = screen.getByText(/^From /);
    expect(source.textContent).toBe('From Remote › Telegram: what the bot does with each message');
    expect(
      within(source).getByRole('link', { name: 'Remote › Telegram' }).getAttribute('href'),
    ).toBe('#remote/telegram');
    expect(screen.queryByText(/next time the session starts/)).toBeNull();
    await userEvent.click(useDefault);
    await userEvent.type(
      screen.getByLabelText('Instructions for this session'),
      'Report only when done.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(client.saveSessionTelegramInstructions).toHaveBeenCalledWith(
      's1',
      'Report only when done.',
    );
  });

  it('offers a restart when saved instructions differ from those the running session started with', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' }, connectable: false });
    savingAnswers({ instructionsApplyAfterRestart: true });
    let finishRestart: (launched: { target: string; sessionId: string }) => void = () => undefined;
    client.restartToApplyTelegramInstructions.mockReturnValue(
      new Promise((resolve) => {
        finishRestart = resolve;
      }),
    );
    render(<SessionTelegramSection sessionId="s1" />);
    await saveOwnInstructions();
    expect(await screen.findByText('Applies after a restart.')).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Restart now' }));
    expect(client.restartToApplyTelegramInstructions).toHaveBeenCalledWith('s1');
    expect(screen.getByRole('button', { name: 'Restarting…' })).toHaveProperty('disabled', true);
    finishRestart({ target: 'trk-1', sessionId: 's1' });
    await vi.waitFor(() => {
      expect(screen.queryByText('Applies after a restart.')).toBeNull();
    });
  });

  it('offers no restart when the saved instructions are those the session runs with', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' }, connectable: false });
    savingAnswers({ instructionsApplyAfterRestart: false });
    render(<SessionTelegramSection sessionId="s1" />);
    await saveOwnInstructions();
    await vi.waitFor(() => {
      expect(client.saveSessionTelegramInstructions).toHaveBeenCalled();
    });
    expect(screen.queryByText('Applies after a restart.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restart now' })).toBeNull();
  });

  it('shows why the restart for new instructions failed and keeps offering it', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' }, connectable: false });
    savingAnswers({ instructionsApplyAfterRestart: true });
    client.restartToApplyTelegramInstructions.mockRejectedValue(
      new Error('Claude Code did not exit'),
    );
    render(<SessionTelegramSection sessionId="s1" />);
    await saveOwnInstructions();
    await userEvent.click(await screen.findByRole('button', { name: 'Restart now' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Claude Code did not exit');
    expect(screen.getByRole('button', { name: 'Restart now' })).toBeDefined();
  });

  it('offers a restart after going back to the default when the session started with its own', async () => {
    sessionHas({
      bot: { username: 'trk_00000001_bot' },
      connectable: false,
      instructions: 'Report only when done.',
    });
    savingAnswers({ instructions: null, instructionsApplyAfterRestart: true });
    render(<SessionTelegramSection sessionId="s1" />);
    await userEvent.click(
      await screen.findByRole('switch', { name: 'Default reply instructions' }),
    );
    expect(await screen.findByText('Applies after a restart.')).toBeDefined();
  });

  it('goes back to the default instructions when the toggle is turned on', async () => {
    sessionHas({ instructions: 'Report only when done.' });
    client.saveSessionTelegramInstructions.mockResolvedValue({
      bot: null,
      ownBot: false,
      declined: false,
      connectable: true,
      outsideBoard: false,
      instructions: null,
    });
    render(<SessionTelegramSection sessionId="s1" />);
    const field = await screen.findByLabelText<HTMLTextAreaElement>(
      'Instructions for this session',
    );
    expect(field.value).toBe('Report only when done.');
    await userEvent.click(screen.getByRole('switch', { name: 'Default reply instructions' }));
    expect(client.saveSessionTelegramInstructions).toHaveBeenCalledWith('s1', null);
    expect(screen.queryByLabelText('Instructions for this session')).toBeNull();
  });

  it('lets a signed-out account disconnect the bot a session still holds', async () => {
    accountIs('signed-out');
    sessionHas({ bot: { username: 'trk_00000001_bot' }, connectable: false });
    client.disconnectSessionTelegram.mockResolvedValue({ target: 'trk-1', sessionId: 's1' });
    render(<SessionTelegramSection sessionId="s1" />);
    expect(within(await section()).getByRole('link', { name: 'Remote tab' })).toBeDefined();
    expect(screen.getByRole('link', { name: '@trk_00000001_bot' })).toBeDefined();
    expect(screen.queryByRole('switch', { name: 'Default reply instructions' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect bot' }));
    sessionHas({ connectable: false });
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(client.disconnectSessionTelegram).toHaveBeenCalledWith('s1');
  });

  it('says the restart moves a session that runs outside the board into it', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' }, outsideBoard: true });
    render(<SessionTelegramSection sessionId="s1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect bot' }));
    expect(screen.getByText('This restarts the session in the board. Continue?')).toBeDefined();
  });

  it('offers no bot action when the board cannot tell how the session was started', async () => {
    sessionHas({ connectable: false });
    render(<SessionTelegramSection sessionId="s1" />);
    expect(within(await section()).getByText('No bot')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Connect bot' })).toBeNull();
  });

  it('starts a fresh instructions draft for another session', async () => {
    sessionHas({ instructions: 'For the first session' });
    const { rerender } = render(<SessionTelegramSection sessionId="s1" />);
    const first = await screen.findByLabelText<HTMLTextAreaElement>(
      'Instructions for this session',
    );
    await userEvent.type(first, ' and more');
    sessionHas({ instructions: null });
    rerender(<SessionTelegramSection sessionId="s2" />);
    expect(
      await screen.findByRole('switch', { name: 'Default reply instructions', checked: true }),
    ).toBeDefined();
    expect(screen.queryByLabelText('Instructions for this session')).toBeNull();
  });

  it('offers to change the bot of a session in a dialog listing the bots', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' } });
    client.listSessionTelegramBots.mockResolvedValue({
      bots: [{ username: 'trk_00000001_bot', name: 'Fix login', holder: { kind: 'this-session' } }],
    });
    render(<SessionTelegramSection sessionId="s1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change bot' }));
    const dialog = screen.getByRole('dialog', { name: 'Choose a bot' });
    expect(await within(dialog).findByText('This session')).toBeDefined();
    expect(client.listSessionTelegramBots).toHaveBeenCalledWith('s1');
  });

  it('offers to choose a bot when the session has none', async () => {
    sessionHas({});
    client.listSessionTelegramBots.mockResolvedValue({ bots: [] });
    render(<SessionTelegramSection sessionId="s1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Choose bot' }));
    expect(screen.getByRole('dialog', { name: 'Choose a bot' })).toBeDefined();
  });

  it('shows the new bot after switching', async () => {
    sessionHas({ bot: { username: 'trk_00000001_bot' } });
    client.listSessionTelegramBots.mockResolvedValue({
      bots: [
        { username: 'trk_00000001_bot', name: 'Fix login', holder: { kind: 'this-session' } },
        { username: 'trk_00000002_bot', name: 'Claude Code session', holder: { kind: 'free' } },
      ],
    });
    client.chooseSessionTelegramBot.mockResolvedValue({ target: 'trk-1', sessionId: 's1' });
    render(<SessionTelegramSection sessionId="s1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change bot' }));
    await userEvent.click(await screen.findByRole('button', { name: /@trk_00000002_bot/ }));
    sessionHas({ bot: { username: 'trk_00000002_bot' } });
    await userEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(await screen.findByRole('link', { name: '@trk_00000002_bot' })).toBeDefined();
    expect(screen.queryByRole('dialog', { name: 'Choose a bot' })).toBeNull();
  });
});
