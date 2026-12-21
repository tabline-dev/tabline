import {
  BotFatherBusy,
  BotFatherRefused,
  BotFatherSilent,
  BotLimitReached,
  TelegramRequestFailed,
} from '@tracker/core';
import { describe, expect, it } from 'vitest';
import {
  busySecondsIn,
  conversationalBotFather,
  isBotLimitReply,
  tokenIn,
} from '../../src/telegram/bot-father.ts';
import { scriptedChat } from './scripted-chat.ts';

const token = '7012345678:AAHk3xY_Zq9-wErTyUiOpAsDfGhJkLzXcVb';

const askName =
  'Alright, a new bot. How are we going to call it? Please choose a name for your bot.';
const askUsername =
  "Good. Now let's choose a username for your bot. It must end in `bot`. Like this, for example: TetrisBot or tetris_bot.";
const created = `Done! Congratulations on your new bot. You will find it at t.me/tabline_0a1b2c3d_bot.\n\nUse this token to access the HTTP API:\n${token}\nKeep your token secure.`;
const limit =
  'That I cannot do. You come to me asking for more than 20 bots. Too many bots for one account.';
const tooMany = 'Too many attempts. Please try again in 8 seconds.';
const chooseBot = 'Choose a bot to change name.';
const cancelled = 'The command newbot has been cancelled. Anything else for me to do?';

describe('BotFather replies', () => {
  it('finds the bot token and its id in the creation reply', () => {
    expect(tokenIn(created)).toEqual({ token, botId: '7012345678' });
    expect(tokenIn('Sorry, this username is already taken.')).toBeNull();
  });

  it('reads how long BotFather asks to wait', () => {
    expect(busySecondsIn(tooMany)).toBe(8);
    expect(busySecondsIn('Sorry, too many attempts. Please try again in 2373 seconds.')).toBe(2373);
    expect(busySecondsIn(askName)).toBeNull();
  });

  it('recognises the bot limit reply', () => {
    expect(isBotLimitReply(limit)).toBe(true);
    expect(isBotLimitReply(askName)).toBe(false);
  });
});

describe('BotFather conversation', () => {
  it('creates a bot by sending the command, the name and the username', async () => {
    const chat = scriptedChat([
      { expectSent: '/newbot', reply: askName },
      { expectSent: 'Fix the login page', reply: askUsername },
      { expectSent: 'tabline_0a1b2c3d_bot', reply: created },
    ]);
    const botFather = conversationalBotFather(chat);
    expect(await botFather.createBot('Fix the login page', 'tabline_0a1b2c3d_bot')).toEqual({
      token,
      botId: '7012345678',
    });
  });

  it('throws BotLimitReached when the account has as many bots as allowed', async () => {
    const chat = scriptedChat([{ expectSent: '/newbot', reply: limit }]);
    await expect(conversationalBotFather(chat).createBot('Name', 'tabline_1_bot')).rejects.toThrow(
      BotLimitReached,
    );
  });

  it('throws BotFatherBusy with the wait BotFather names', async () => {
    const chat = scriptedChat([{ expectSent: '/newbot', reply: tooMany }]);
    const failure = conversationalBotFather(chat).createBot('Name', 'tabline_1_bot');
    await expect(failure).rejects.toThrow(BotFatherBusy);
    await expect(failure).rejects.toMatchObject({ retryAfterSeconds: 8 });
  });

  it('turns a Telegram flood wait into BotFatherBusy', async () => {
    const chat = scriptedChat([
      { expectSent: '/newbot', reply: new TelegramRequestFailed('FLOOD_WAIT_X', 42) },
    ]);
    await expect(
      conversationalBotFather(chat).createBot('Name', 'tabline_1_bot'),
    ).rejects.toMatchObject({ name: 'BotFatherBusy', retryAfterSeconds: 42 });
  });

  it('cancels the command and throws BotFatherRefused when the username is taken', async () => {
    const taken = 'Sorry, this username is already taken. Please try something different.';
    const chat = scriptedChat([
      { expectSent: '/newbot', reply: askName },
      { expectSent: 'Name', reply: askUsername },
      { expectSent: 'tabline_1_bot', reply: taken },
      { expectSent: '/cancel', reply: cancelled },
    ]);
    await expect(conversationalBotFather(chat).createBot('Name', 'tabline_1_bot')).rejects.toThrow(
      new BotFatherRefused(taken),
    );
    expect(chat.sent.at(-1)).toBe('/cancel');
  });

  it('reports a silent BotFather as such and cancels without waiting long for the answer', async () => {
    const chat = scriptedChat([
      { expectSent: '/newbot', reply: askName },
      { expectSent: 'Name', reply: new BotFatherSilent(30_000) },
      { expectSent: '/cancel', reply: new BotFatherSilent(5000) },
    ]);
    const botFather = conversationalBotFather(chat, {
      replyWaitMs: 30_000,
      cancelReplyWaitMs: 5000,
    });
    await expect(botFather.createBot('Name', 'tabline_1_bot')).rejects.toThrow(BotFatherSilent);
    expect(chat.replyWaits).toEqual([30_000, 30_000, 5000]);
  });

  it('deletes a bot after confirming', async () => {
    const chat = scriptedChat([
      { expectSent: '/deletebot', reply: 'Choose a bot to delete.' },
      {
        expectSent: '@tabline_1_bot',
        reply:
          "OK, you selected @tabline_1_bot. Are you sure?\n\nSend 'Yes, I am totally sure.' to confirm you really want to delete this bot.",
      },
      { expectSent: 'Yes, I am totally sure.', reply: 'Done! The bot is gone. /help' },
    ]);
    await conversationalBotFather(chat).deleteBot('tabline_1_bot');
    expect(chat.sent).toHaveLength(3);
  });

  it.each([
    ['setName', '/setname', 'New name', 'New name', 'Success! Name updated. /help'],
    [
      'setDescription',
      '/setdescription',
      'Talks about the card',
      'Talks about the card',
      'Success! Description updated. /help',
    ],
    ['setDescription', '/setdescription', '', '/empty', 'Success! Description updated. /help'],
    [
      'setAbout',
      '/setabouttext',
      'A tracker bot',
      'A tracker bot',
      'Success! About section updated.',
    ],
  ] as const)(
    '%s picks the bot and sends %s with the value',
    async (method, command, value, sent, done) => {
      const chat = scriptedChat([
        { expectSent: command, reply: chooseBot },
        { expectSent: '@tabline_1_bot', reply: 'OK. Send me the new value.' },
        { expectSent: sent, reply: done },
      ]);
      await conversationalBotFather(chat)[method]('tabline_1_bot', value);
      expect(chat.sent).toEqual([command, '@tabline_1_bot', sent]);
    },
  );

  it('sets the profile photo by sending the image', async () => {
    const chat = scriptedChat([
      { expectSent: '/setuserpic', reply: 'Choose a bot to change profile photo.' },
      { expectSent: '@tabline_1_bot', reply: 'OK. Send me the new profile photo for the bot.' },
      { expectSent: 'photo:/tmp/avatar.png', reply: 'Success! Profile photo updated. /help' },
    ]);
    await conversationalBotFather(chat).setUserpic('tabline_1_bot', '/tmp/avatar.png');
    expect(chat.sent).toHaveLength(3);
  });

  it('sends the command menu one command per line, or /empty to clear it', async () => {
    const list = scriptedChat([
      { expectSent: '/setcommands', reply: chooseBot },
      { expectSent: '@tabline_1_bot', reply: 'OK. Send me a list of commands for your bot.' },
      {
        expectSent: 'status - Show the card\nstop - Pause the work',
        reply: 'Success! Command list updated. /help',
      },
    ]);
    await conversationalBotFather(list).setCommands('tabline_1_bot', [
      { command: 'status', description: 'Show the card' },
      { command: '/stop', description: 'Pause the work' },
    ]);
    const cleared = scriptedChat([
      { expectSent: '/setcommands', reply: chooseBot },
      { expectSent: '@tabline_1_bot', reply: 'OK. Send me a list of commands for your bot.' },
      { expectSent: '/empty', reply: 'Success! Command list updated. /help' },
    ]);
    await conversationalBotFather(cleared).setCommands('tabline_1_bot', []);
  });

  it('refuses when BotFather does not know the bot', async () => {
    const chat = scriptedChat([
      { expectSent: '/setname', reply: chooseBot },
      { expectSent: '@someone_else_bot', reply: 'Invalid bot selected.' },
      { expectSent: '/cancel', reply: cancelled },
    ]);
    await expect(conversationalBotFather(chat).setName('someone_else_bot', 'Name')).rejects.toThrow(
      new BotFatherRefused('Invalid bot selected.'),
    );
  });

  it('refuses when the value is not accepted', async () => {
    const chat = scriptedChat([
      { expectSent: '/setname', reply: chooseBot },
      { expectSent: '@tabline_1_bot', reply: 'OK. Send me the new name for your bot.' },
      { expectSent: 'x'.repeat(65), reply: 'Sorry, the name is too long.' },
      { expectSent: '/cancel', reply: cancelled },
    ]);
    await expect(
      conversationalBotFather(chat).setName('tabline_1_bot', 'x'.repeat(65)),
    ).rejects.toThrow(BotFatherRefused);
  });

  it('holds one conversation at a time', async () => {
    const chat = scriptedChat([
      { expectSent: '/setname', reply: chooseBot },
      { expectSent: '@tabline_1_bot', reply: 'OK.' },
      { expectSent: 'First', reply: 'Success! Name updated.' },
      { expectSent: '/setname', reply: chooseBot },
      { expectSent: '@tabline_2_bot', reply: 'OK.' },
      { expectSent: 'Second', reply: 'Success! Name updated.' },
    ]);
    const botFather = conversationalBotFather(chat);
    await Promise.all([
      botFather.setName('tabline_1_bot', 'First'),
      botFather.setName('tabline_2_bot', 'Second'),
    ]);
    expect(chat.sent).toHaveLength(6);
  });
});
