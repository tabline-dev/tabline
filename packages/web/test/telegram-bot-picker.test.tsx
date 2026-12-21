import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TelegramBotChoice } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  listSessionTelegramBots: vi.fn(),
  createSessionTelegramBot: vi.fn(),
  chooseSessionTelegramBot: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { TelegramBotPicker } = await import('../src/components/TelegramBotPicker.tsx');

const ownBot: TelegramBotChoice = {
  username: 'tabline_own_bot',
  name: 'Fix login',
  holder: { kind: 'this-session' },
};
const heldBot: TelegramBotChoice = {
  username: 'tabline_held_bot',
  name: 'Write docs',
  holder: { kind: 'other-session', sessionId: 's2', sessionTitle: 'Write docs', cardId: 7 },
};
const reservedBot: TelegramBotChoice = {
  username: 'tabline_reserved_bot',
  name: 'Starting',
  holder: { kind: 'reserved' },
};
const freeBot: TelegramBotChoice = {
  username: 'tabline_free_bot',
  name: 'Claude Code session',
  holder: { kind: 'free' },
};

function boardHas(bots: readonly TelegramBotChoice[]): void {
  client.listSessionTelegramBots.mockResolvedValue({ bots });
}

function renderPicker(outsideBoard = false, usesOwnBot = false) {
  const onClose = vi.fn();
  const onSwitched = vi.fn();
  render(
    <TelegramBotPicker
      sessionId="s1"
      outsideBoard={outsideBoard}
      usesOwnBot={usesOwnBot}
      onClose={onClose}
      onSwitched={onSwitched}
    />,
  );
  return { onClose, onSwitched };
}

const botRow = (username: string) =>
  screen.findByRole('button', { name: new RegExp(`@${username}`) });

describe('TelegramBotPicker', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    boardHas([ownBot, heldBot, reservedBot, freeBot]);
  });

  it('lists every bot with its name and who holds it and marks the current one', async () => {
    renderPicker();
    const dialog = screen.getByRole('dialog', { name: 'Choose a bot' });
    const own = await botRow('tabline_own_bot');
    expect(own.textContent).toBe('@tabline_own_botFix loginThis session');
    expect(own.getAttribute('aria-current')).toBe('true');
    expect((await botRow('tabline_held_bot')).textContent).toBe(
      '@tabline_held_botWrite docsSession «Write docs» (card #7)',
    );
    const reserved = await botRow('tabline_reserved_bot');
    expect(reserved.textContent).toContain('@tabline_reserved_botStartingReserved');
    expect(reserved.hasAttribute('disabled')).toBe(false);
    expect(reserved.getAttribute('aria-disabled')).toBe('true');
    expect(reserved.getAttribute('aria-describedby')).not.toBeNull();
    expect(
      document.getElementById(reserved.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Reserved for a session that is starting');
    expect((await botRow('tabline_free_bot')).textContent).toBe(
      '@tabline_free_botClaude Code sessionFree',
    );
    expect(within(dialog).getByRole('button', { name: 'New bot' })).toBeDefined();
  });

  it('switches to a free bot only after confirming the restart', async () => {
    client.chooseSessionTelegramBot.mockResolvedValue({ target: 'tabline-1', sessionId: 's1' });
    const { onSwitched } = renderPicker();
    await userEvent.click(await botRow('tabline_free_bot'));
    expect(screen.getByText('The session restarts to switch bots.')).toBeDefined();
    expect(client.chooseSessionTelegramBot).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(client.chooseSessionTelegramBot).toHaveBeenCalledWith('s1', 'tabline_free_bot', null);
    await vi.waitFor(() => {
      expect(onSwitched).toHaveBeenCalledOnce();
    });
  });

  it('says the restart moves a session running outside the board into it', async () => {
    renderPicker(true);
    await userEvent.click(await botRow('tabline_free_bot'));
    expect(screen.getByText('The session restarts in the board to switch bots.')).toBeDefined();
  });

  it('says a session on its own bot keeps that bot as it is after the switch', async () => {
    renderPicker(true, true);
    await userEvent.click(await botRow('tabline_free_bot'));
    expect(
      screen.getByText(
        'The session restarts in the board and uses @tabline_free_bot instead of your own bot (~/.claude/channels/telegram). Your own bot stays as it is.',
      ),
    ).toBeDefined();
  });

  it('says a session on its own bot keeps that bot as it is when a bot moves to it', async () => {
    renderPicker(false, true);
    await userEvent.click(await botRow('tabline_held_bot'));
    expect(
      screen.getByText(
        '«Write docs» gets a new bot when it restarts. If it is running, it keeps working without Telegram until then. The session restarts and uses @tabline_held_bot instead of your own bot (~/.claude/channels/telegram). Your own bot stays as it is.',
      ),
    ).toBeDefined();
  });

  it('asks before moving a bot from another session and says that session loses it', async () => {
    client.chooseSessionTelegramBot.mockResolvedValue({ target: 'tabline-1', sessionId: 's1' });
    renderPicker();
    await userEvent.click(await botRow('tabline_held_bot'));
    expect(
      screen.getByText('Move @tabline_held_bot from «Write docs» to this session?'),
    ).toBeDefined();
    expect(
      screen.getByText(
        '«Write docs» gets a new bot when it restarts. If it is running, it keeps working without Telegram until then. This session restarts.',
      ),
    ).toBeDefined();
    await userEvent.click(screen.getByRole('button', { name: 'Move bot' }));
    expect(client.chooseSessionTelegramBot).toHaveBeenCalledWith('s1', 'tabline_held_bot', 's2');
  });

  it('goes back to the list when the confirmation is cancelled', async () => {
    renderPicker();
    await userEvent.click(await botRow('tabline_free_bot'));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await botRow('tabline_free_bot')).toBeDefined();
    expect(client.chooseSessionTelegramBot).not.toHaveBeenCalled();
  });

  it('keeps the focus in the dialog while asking and after going back', async () => {
    renderPicker();
    await userEvent.click(await botRow('tabline_free_bot'));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(await botRow('tabline_free_bot'));
  });

  it('names the confirmation by its question and describes it by what happens', async () => {
    renderPicker();
    await userEvent.click(await botRow('tabline_held_bot'));
    const confirmation = screen.getByRole('group', {
      name: 'Move @tabline_held_bot from «Write docs» to this session?',
    });
    expect(confirmation.getAttribute('aria-describedby')).not.toBeNull();
    expect(
      document.getElementById(confirmation.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toContain('gets a new bot when it restarts');
  });

  it('goes back to the list on Escape while asking, without closing the picker', async () => {
    const { onClose } = renderPicker();
    await userEvent.click(await botRow('tabline_free_bot'));
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Choose a bot' }), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(await botRow('tabline_free_bot')).toBeDefined();
  });

  it('keeps Cancel disabled while the switch runs', async () => {
    client.chooseSessionTelegramBot.mockReturnValue(new Promise(() => undefined));
    renderPicker();
    await userEvent.click(await botRow('tabline_free_bot'));
    await userEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(screen.getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true);
  });

  it('does nothing when a reserved bot is chosen', async () => {
    renderPicker();
    await userEvent.click(await botRow('tabline_reserved_bot'));
    expect(screen.queryByRole('group')).toBeNull();
    expect(client.chooseSessionTelegramBot).not.toHaveBeenCalled();
  });

  it('stays open and says so when the board finds the bot already serves this session', async () => {
    client.chooseSessionTelegramBot.mockResolvedValue({ sessionId: 's1', unchanged: true });
    const { onClose, onSwitched } = renderPicker();
    await userEvent.click(await botRow('tabline_free_bot'));
    await userEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(await screen.findByText('This session already uses @tabline_free_bot.')).toBeDefined();
    expect(onSwitched).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(client.listSessionTelegramBots).toHaveBeenCalledTimes(2);
  });

  it('says so when the new bot is gone from the list before it can be chosen', async () => {
    client.createSessionTelegramBot.mockResolvedValue({
      username: 'tabline_new_bot',
      name: 'Claude Code session',
      holder: { kind: 'free' },
    });
    renderPicker();
    await botRow('tabline_own_bot');
    await userEvent.click(screen.getByRole('button', { name: 'New bot' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      '@tabline_new_bot is no longer on the board; choose another bot',
    );
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('closes without a request when the current bot is chosen', async () => {
    const { onClose } = renderPicker();
    await userEvent.click(await botRow('tabline_own_bot'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(client.chooseSessionTelegramBot).not.toHaveBeenCalled();
  });

  it('shows why the switch failed', async () => {
    client.chooseSessionTelegramBot.mockRejectedValue(new Error('Claude Code did not exit'));
    renderPicker();
    await userEvent.click(await botRow('tabline_free_bot'));
    await userEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Claude Code did not exit');
  });

  it('creates a new bot, shows it in the list and asks to switch to it', async () => {
    const newBot: TelegramBotChoice = {
      username: 'tabline_new_bot',
      name: 'Claude Code session',
      holder: { kind: 'free' },
    };
    let finish: (bot: TelegramBotChoice) => void = () => undefined;
    client.createSessionTelegramBot.mockReturnValue(
      new Promise<TelegramBotChoice>((resolve) => {
        finish = resolve;
      }),
    );
    renderPicker();
    await botRow('tabline_own_bot');
    await userEvent.click(screen.getByRole('button', { name: 'New bot' }));
    const busy = screen.getByRole('button', { name: 'Creating a bot…' });
    expect(busy.hasAttribute('disabled')).toBe(true);
    boardHas([ownBot, heldBot, reservedBot, freeBot, newBot]);
    finish(newBot);
    expect(await screen.findByText('The session restarts to switch bots.')).toBeDefined();
    expect(screen.getByText(/@tabline_new_bot/)).toBeDefined();
    expect(client.createSessionTelegramBot).toHaveBeenCalledWith('s1');
  });

  it('shows why a new bot could not be created', async () => {
    client.createSessionTelegramBot.mockRejectedValue(
      new Error('The Telegram account already has as many bots as BotFather allows'),
    );
    renderPicker();
    await botRow('tabline_own_bot');
    await userEvent.click(screen.getByRole('button', { name: 'New bot' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The Telegram account already has as many bots as BotFather allows',
    );
    expect(screen.getByRole('button', { name: 'New bot' })).toBeDefined();
  });

  it('closes on Escape without letting the settings around it close too', async () => {
    const outer = vi.fn();
    const onClose = vi.fn();
    render(
      <div role="dialog" aria-label="Session settings" tabIndex={-1} onKeyDown={outer}>
        <TelegramBotPicker
          sessionId="s1"
          outsideBoard={false}
          usesOwnBot={false}
          onClose={onClose}
          onSwitched={vi.fn()}
        />
      </div>,
    );
    await botRow('tabline_own_bot');
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Choose a bot' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
    expect(outer).not.toHaveBeenCalled();
  });
});
