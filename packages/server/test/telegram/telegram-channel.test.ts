import { describe, expect, it } from 'vitest';
import {
  hasTelegramChannel,
  telegramChannel,
  withoutTelegramChannel,
  withTelegramChannel,
} from '../../src/telegram/telegram-channel.ts';

describe('the Telegram channel flag', () => {
  it('names the official Telegram plugin', () => {
    expect(telegramChannel).toBe('plugin:telegram@claude-plugins-official');
  });

  it('adds the channel after the other launch arguments', () => {
    expect(withTelegramChannel(['--model', 'opus'])).toEqual([
      '--model',
      'opus',
      '--channels',
      'plugin:telegram@claude-plugins-official',
    ]);
  });

  it('does not add the channel twice', () => {
    const args = ['--channels', telegramChannel, '--model', 'opus'];
    expect(withTelegramChannel(args)).toEqual(args);
    expect(withTelegramChannel([`--channels=${telegramChannel}`])).toEqual([
      `--channels=${telegramChannel}`,
    ]);
  });

  it('sees the channel written as one argument or two', () => {
    expect(hasTelegramChannel(['--channels', telegramChannel])).toBe(true);
    expect(hasTelegramChannel([`--channels=${telegramChannel}`])).toBe(true);
    expect(hasTelegramChannel(['--channels', 'plugin:other@market'])).toBe(false);
    expect(hasTelegramChannel(['--model', telegramChannel])).toBe(false);
    expect(hasTelegramChannel([])).toBe(false);
  });

  it('removes only the Telegram channel', () => {
    expect(
      withoutTelegramChannel([
        '--model',
        'opus',
        '--channels',
        telegramChannel,
        `--channels=${telegramChannel}`,
        '--channels',
        'plugin:other@market',
      ]),
    ).toEqual(['--model', 'opus', '--channels', 'plugin:other@market']);
  });
});
