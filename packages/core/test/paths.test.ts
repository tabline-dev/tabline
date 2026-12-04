import { describe, expect, it } from 'vitest';
import {
  databasePath,
  errorLogPath,
  telegramAccountPath,
  telegramBotFolder,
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
});
