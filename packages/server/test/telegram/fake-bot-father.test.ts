import { BotFatherBusy, BotFatherRefused, BotLimitReached } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { tokenIn } from '../../src/telegram/bot-father.ts';
import { fakeBotFather } from './fake-bot-father.ts';

describe('fake BotFather', () => {
  it('creates bots with tokens shaped like real ones and keeps their profile', async () => {
    const botFather = fakeBotFather();
    const created = await botFather.createBot('Card one', 'trk_1_bot');
    expect(tokenIn(created.token)).toEqual(created);
    await botFather.setName('trk_1_bot', 'Renamed');
    await botFather.setCommands('trk_1_bot', [{ command: 'status', description: 'Show it' }]);
    expect(botFather.bots.get('trk_1_bot')).toMatchObject({
      name: 'Renamed',
      commands: [{ command: 'status', description: 'Show it' }],
    });
    await botFather.deleteBot('trk_1_bot');
    expect(botFather.bots.size).toBe(0);
  });

  it('refuses past the bot limit, for unknown bots and while busy', async () => {
    const botFather = fakeBotFather();
    botFather.botLimit = 1;
    await botFather.createBot('One', 'trk_1_bot');
    await expect(botFather.createBot('Two', 'trk_2_bot')).rejects.toThrow(BotLimitReached);
    await expect(botFather.setName('trk_9_bot', 'Name')).rejects.toThrow(BotFatherRefused);
    botFather.busyForSeconds = 30;
    await expect(botFather.setAbout('trk_1_bot', 'About')).rejects.toMatchObject({
      name: BotFatherBusy.name,
      retryAfterSeconds: 30,
    });
    expect(botFather.calls).toHaveLength(4);
  });
});
