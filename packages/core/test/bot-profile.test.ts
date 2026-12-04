import { describe, expect, it } from 'vitest';
import {
  appliedProfileHashes,
  defaultBotProfile,
  recordAppliedProfileHash,
  saveTelegramBotProfile,
  telegramBotProfile,
} from '../src/bot-profile.ts';
import { addTelegramBot, listTelegramBots } from '../src/telegram-bots.ts';
import { tempDatabase } from './temp-database.ts';

describe('the Telegram bot profile', () => {
  it('starts from a name template of the session and nothing else', () => {
    expect(telegramBotProfile(tempDatabase())).toEqual({
      nameTemplate: '{session}',
      description: '',
      about: '',
      commands: [],
      avatar: null,
    });
    expect(defaultBotProfile.nameTemplate).toBe('{session}');
  });

  it('keeps the saved profile', () => {
    const db = tempDatabase();
    const profile = {
      nameTemplate: 'Claude: {session}',
      description: 'Works on your code.',
      about: 'A Claude Code session',
      commands: [{ command: 'status', description: 'Say where you are' }],
      avatar: 'png' as const,
    };
    saveTelegramBotProfile(db, profile);
    expect(telegramBotProfile(db)).toEqual(profile);
  });

  it('records what was last applied to each bot, part by part', () => {
    const db = tempDatabase();
    const bot = addTelegramBot(db, { telegramBotId: '7000000001', username: 'u', token: 't' });
    expect(appliedProfileHashes(db, bot.id)).toEqual({
      name: null,
      description: null,
      about: null,
      userpic: null,
      commands: null,
    });
    recordAppliedProfileHash(db, bot.id, 'about', 'abc');
    recordAppliedProfileHash(db, bot.id, 'name', 'def');
    expect(appliedProfileHashes(db, bot.id)).toMatchObject({ about: 'abc', name: 'def' });
    expect(listTelegramBots(db).map((listed) => listed.id)).toEqual([bot.id]);
  });
});
