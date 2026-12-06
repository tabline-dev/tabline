import { claudeArgumentsProblem } from '@tracker/core';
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

  it('sees the channel among several channels after one flag', () => {
    expect(
      hasTelegramChannel(['--channels', 'plugin:other@market', telegramChannel, '--model', 'x']),
    ).toBe(true);
    expect(
      hasTelegramChannel(['--channels', 'plugin:other@market', '--model', telegramChannel]),
    ).toBe(false);
  });

  it('removes the channel from a list of channels and the flag once the list is empty', () => {
    expect(
      withoutTelegramChannel(['--channels', 'plugin:other@market', telegramChannel, '--verbose']),
    ).toEqual(['--channels', 'plugin:other@market', '--verbose']);
    expect(withoutTelegramChannel(['--channels', telegramChannel, '--verbose'])).toEqual([
      '--verbose',
    ]);
  });
});

describe('the Telegram channel after accepted Claude arguments', () => {
  it.each([
    [[]],
    [['--model', 'opus']],
    [['--verbose']],
    [['--add-dir', '/a', '/b']],
    [['--channels', 'plugin:other@market']],
    [['-d', 'api']],
  ])('stays a flag with its value after %j', (args) => {
    expect(claudeArgumentsProblem(args)).toBeNull();
    const launched = withTelegramChannel(args);
    expect(launched.slice(-2)).toEqual(['--channels', telegramChannel]);
    expect(launched).not.toContain('--');
    expect(claudeArgumentsProblem(launched)).toBeNull();
  });
});
