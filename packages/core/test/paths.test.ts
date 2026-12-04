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
  it('uses TRK_HOME when it is set', () => {
    expect(trackerHome({ TRK_HOME: '/tmp/trk' })).toBe('/tmp/trk');
  });

  it('falls back to .tracker in the home directory', () => {
    expect(trackerHome({})).toMatch(/\/\.tracker$/);
  });

  it('treats an empty TRK_HOME as unset', () => {
    expect(trackerHome({ TRK_HOME: '' })).toMatch(/\/\.tracker$/);
  });
});

describe('file locations', () => {
  it('keeps the database and the error log inside the tracker home', () => {
    expect(databasePath('/tmp/trk')).toBe('/tmp/trk/tracker.db');
    expect(errorLogPath('/tmp/trk')).toBe('/tmp/trk/errors.log');
  });

  it('keeps the Telegram account session in a telegram folder inside the tracker home', () => {
    expect(telegramFolder('/tmp/trk')).toBe('/tmp/trk/telegram');
    expect(telegramAccountPath('/tmp/trk')).toBe('/tmp/trk/telegram/account.session');
  });

  it('keeps each Telegram bot in a folder named by its bot id under telegram/bots', () => {
    expect(telegramBotsFolder('/tmp/trk')).toBe('/tmp/trk/telegram/bots');
    expect(telegramBotFolder('/tmp/trk', '7000000001')).toBe('/tmp/trk/telegram/bots/7000000001');
  });

  it('reads the bot id back from a bot folder of this tracker home', () => {
    expect(telegramBotIdOfFolder('/tmp/trk', '/tmp/trk/telegram/bots/7000000001')).toBe(
      '7000000001',
    );
    expect(telegramBotIdOfFolder('/tmp/trk', '/tmp/trk/telegram/bots/7000000001/')).toBe(
      '7000000001',
    );
  });

  it('reads no bot id from a folder outside the bots folder or not named by a bot id', () => {
    expect(telegramBotIdOfFolder('/tmp/trk', '/home/ada/.claude/channels/telegram')).toBeNull();
    expect(telegramBotIdOfFolder('/tmp/trk', '/tmp/other/telegram/bots/7000000001')).toBeNull();
    expect(telegramBotIdOfFolder('/tmp/trk', '/tmp/trk/telegram/bots/../bots/x')).toBeNull();
    expect(telegramBotIdOfFolder('/tmp/trk', '/tmp/trk/telegram/bots/1/2')).toBeNull();
    expect(telegramBotIdOfFolder('/tmp/trk', '')).toBeNull();
  });
});
