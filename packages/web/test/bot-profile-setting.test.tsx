import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BotProfileQueue, TelegramBotProfile } from '@tracker/core/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  getBotProfile: vi.fn(),
  saveBotProfile: vi.fn(),
  uploadBotAvatar: vi.fn(),
  removeBotAvatar: vi.fn(),
  fetchBotAvatar: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { BotProfileSetting, queueLine } = await import('../src/components/BotProfileSetting.tsx');

const upToDate: BotProfileQueue = { state: 'up-to-date', bots: 0, waitSeconds: null, failures: [] };

const profile: TelegramBotProfile = {
  nameTemplate: '{session}',
  description: 'Works on code.',
  about: '',
  commands: [{ command: 'status', description: 'Say where you are' }],
  avatar: null,
};

function loaded(
  changes: Partial<TelegramBotProfile> = {},
  queue: BotProfileQueue = upToDate,
): { profile: TelegramBotProfile; queue: BotProfileQueue } {
  return { profile: { ...profile, ...changes }, queue };
}

describe('the bot profile in Settings', () => {
  beforeEach(() => {
    for (const mock of Object.values(client)) mock.mockReset();
    client.getBotProfile.mockResolvedValue(loaded());
    client.fetchBotAvatar.mockResolvedValue(null);
  });

  it('shows the profile with counters under the description and the about text', async () => {
    render(<BotProfileSetting />);
    expect(await screen.findByDisplayValue('{session}')).toBeDefined();
    expect(screen.getByLabelText<HTMLTextAreaElement>('Description').value).toBe('Works on code.');
    expect(screen.getByText('14 / 512')).toBeDefined();
    expect(screen.getByText('0 / 120')).toBeDefined();
    expect(screen.getByLabelText<HTMLInputElement>('Command 1').value).toBe('status');
    const queue = screen.getByText('All bots are up to date');
    expect(queue.classList.contains('status-indicator')).toBe(true);
    expect(queue.getAttribute('data-tone')).toBe('on');
  });

  it('labels the bot name field without explaining its placeholder', async () => {
    render(<BotProfileSetting />);
    const name = await screen.findByLabelText('Bot name');
    expect(screen.queryByText(/stands for the session title/)).toBeNull();
    expect(name.hasAttribute('aria-describedby')).toBe(false);
  });

  it('saves the fields and the command rows it adds and removes', async () => {
    client.saveBotProfile.mockImplementation((fields: object) =>
      Promise.resolve({
        kind: 'saved',
        state: { profile: { ...fields, avatar: null }, queue: upToDate },
      }),
    );
    render(<BotProfileSetting />);
    const name = await screen.findByLabelText('Bot name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Claude: {{session}');
    await userEvent.type(screen.getByLabelText('About'), 'A session');
    await userEvent.click(screen.getByRole('button', { name: 'Add command' }));
    await userEvent.type(screen.getByLabelText('Command 2'), 'stop');
    await userEvent.type(screen.getByLabelText('Description of command 2'), 'Stop working');
    await userEvent.click(screen.getByRole('button', { name: 'Remove command 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(client.saveBotProfile).toHaveBeenCalledWith({
      nameTemplate: 'Claude: {session}',
      description: 'Works on code.',
      about: 'A session',
      commands: [{ command: 'stop', description: 'Stop working' }],
    });
  });

  it('shows the problems the board found under their fields', async () => {
    client.saveBotProfile.mockResolvedValue({
      kind: 'refused',
      problems: {
        about: 'At most 120 characters.',
        'commands.0.command': 'Use 1 to 32 lowercase letters, digits or underscores.',
      },
    });
    render(<BotProfileSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('At most 120 characters.')).toBeDefined();
    expect(screen.getByText('Use 1 to 32 lowercase letters, digits or underscores.')).toBeDefined();
    expect(screen.getByLabelText('About').getAttribute('aria-invalid')).toBe('true');
  });

  it('offers no more than 20 commands', async () => {
    client.getBotProfile.mockResolvedValue(
      loaded({
        commands: Array.from({ length: 20 }, (_, index) => ({
          command: `c${String(index)}`,
          description: 'd',
        })),
      }),
    );
    render(<BotProfileSetting />);
    expect(await screen.findByRole('button', { name: 'Add command' })).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('uploads a PNG avatar and refuses other files without asking the board', async () => {
    client.uploadBotAvatar.mockResolvedValue(loaded({ avatar: 'png' }));
    render(<BotProfileSetting />);
    const input = await screen.findByLabelText('Avatar image');
    await userEvent.upload(input, new File(['gif'], 'a.gif', { type: 'image/gif' }), {
      applyAccept: false,
    });
    expect(screen.getByText('Choose a PNG or JPEG image of at most 5 MB.')).toBeDefined();
    expect(client.uploadBotAvatar).not.toHaveBeenCalled();
    const image = new File(['png'], 'a.png', { type: 'image/png' });
    await userEvent.upload(input, image);
    expect(client.uploadBotAvatar).toHaveBeenCalledWith(image);
    expect(await screen.findByRole('button', { name: 'Remove' })).toBeDefined();
  });

  it('removes the avatar', async () => {
    client.getBotProfile.mockResolvedValue(loaded({ avatar: 'png' }));
    client.removeBotAvatar.mockResolvedValue(loaded());
    render(<BotProfileSetting />);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    });
  });

  it('shows the update queue and the bots that failed', async () => {
    client.getBotProfile.mockResolvedValue(
      loaded(
        {},
        {
          state: 'waiting',
          bots: 3,
          waitSeconds: 120,
          failures: [{ username: 'tabline_00000001_bot', reason: 'BotFather refused: Sorry.' }],
        },
      ),
    );
    render(<BotProfileSetting />);
    const queue = await screen.findByText('Waiting 120 s: BotFather asked to slow down');
    expect(queue.getAttribute('data-tone')).toBe('pending');
    expect(screen.getByText('@tabline_00000001_bot: BotFather refused: Sorry.')).toBeDefined();
  });
});

describe('queueLine', () => {
  it('says what the queue does', () => {
    expect(queueLine(upToDate)).toBe('All bots are up to date');
    expect(queueLine({ ...upToDate, state: 'updating', bots: 3 })).toBe('Updating 3 bots…');
    expect(queueLine({ ...upToDate, state: 'updating', bots: 1 })).toBe('Updating 1 bot…');
    expect(queueLine({ ...upToDate, state: 'waiting', bots: 2, waitSeconds: 120 })).toBe(
      'Waiting 120 s: BotFather asked to slow down',
    );
  });
});
