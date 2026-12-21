import { BotFatherBusy, BotFatherRefused, BotLimitReached } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { tokenIn } from '../../src/telegram/bot-father.ts';
import { fakeBotFather } from './fake-bot-father.ts';

describe('fake BotFather', () => {
  it('creates bots with tokens shaped like real ones and keeps their profile', async () => {
    const botFather = fakeBotFather();
    const created = await botFather.createBot('Card one', 'tabline_1_bot');
    expect(tokenIn(created.token)).toEqual(created);
    await botFather.setName('tabline_1_bot', 'Renamed');
    await botFather.setCommands('tabline_1_bot', [{ command: 'status', description: 'Show it' }]);
    expect(botFather.bots.get('tabline_1_bot')).toMatchObject({
      name: 'Renamed',
      commands: [{ command: 'status', description: 'Show it' }],
    });
    await botFather.deleteBot('tabline_1_bot');
    expect(botFather.bots.size).toBe(0);
  });

  it('refuses past the bot limit, for unknown bots and while busy', async () => {
    const botFather = fakeBotFather();
    botFather.botLimit = 1;
    await botFather.createBot('One', 'tabline_1_bot');
    await expect(botFather.createBot('Two', 'tabline_2_bot')).rejects.toThrow(BotLimitReached);
    await expect(botFather.setName('tabline_9_bot', 'Name')).rejects.toThrow(BotFatherRefused);
    botFather.busyForSeconds = 30;
    await expect(botFather.setAbout('tabline_1_bot', 'About')).rejects.toMatchObject({
      name: BotFatherBusy.name,
      retryAfterSeconds: 30,
    });
    expect(botFather.calls).toHaveLength(4);
  });
});
