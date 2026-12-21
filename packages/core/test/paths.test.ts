import { describe, expect, it } from 'vitest';
import {
  databasePath,
  errorLogPath,
  telegramAccountPath,
  telegramBotFolder,
  telegramBotIdOfFolder,
  telegramBotsFolder,
  telegramFolder,
  trackerHome,
} from '../src/paths.ts';

describe('trackerHome', () => {
  it('uses TABLINE_HOME when it is set', () => {
    expect(trackerHome({ TABLINE_HOME: '/tmp/tabline' })).toBe('/tmp/tabline');
  });

  it('falls back to .tabline in the home directory', () => {
    expect(trackerHome({})).toMatch(/\/\.tabline$/);
  });

  it('treats an empty TABLINE_HOME as unset', () => {
    expect(trackerHome({ TABLINE_HOME: '' })).toMatch(/\/\.tabline$/);
  });
});

describe('file locations', () => {
  it('keeps the database and the error log inside the tracker home', () => {
    expect(databasePath('/tmp/tabline')).toBe('/tmp/tabline/tracker.db');
    expect(errorLogPath('/tmp/tabline')).toBe('/tmp/tabline/errors.log');
  });

  it('keeps the Telegram account session in a telegram folder inside the tracker home', () => {
    expect(telegramFolder('/tmp/tabline')).toBe('/tmp/tabline/telegram');
    expect(telegramAccountPath('/tmp/tabline')).toBe('/tmp/tabline/telegram/account.session');
  });

  it('keeps each Telegram bot in a folder named by its bot id under telegram/bots', () => {
    expect(telegramBotsFolder('/tmp/tabline')).toBe('/tmp/tabline/telegram/bots');
    expect(telegramBotFolder('/tmp/tabline', '7000000001')).toBe(
      '/tmp/tabline/telegram/bots/7000000001',
    );
  });

  it('reads the bot id back from a bot folder of this tracker home', () => {
    expect(telegramBotIdOfFolder('/tmp/tabline', '/tmp/tabline/telegram/bots/7000000001')).toBe(
      '7000000001',
    );
    expect(telegramBotIdOfFolder('/tmp/tabline', '/tmp/tabline/telegram/bots/7000000001/')).toBe(
      '7000000001',
    );
  });

  it('reads no bot id from a folder outside the bots folder or not named by a bot id', () => {
    expect(telegramBotIdOfFolder('/tmp/tabline', '/home/ada/.claude/channels/telegram')).toBeNull();
    expect(telegramBotIdOfFolder('/tmp/tabline', '/tmp/other/telegram/bots/7000000001')).toBeNull();
    expect(
      telegramBotIdOfFolder('/tmp/tabline', '/tmp/tabline/telegram/bots/../bots/x'),
    ).toBeNull();
    expect(telegramBotIdOfFolder('/tmp/tabline', '/tmp/tabline/telegram/bots/1/2')).toBeNull();
    expect(telegramBotIdOfFolder('/tmp/tabline', '')).toBeNull();
  });
});
