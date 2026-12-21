import { addTelegramBot, databasePath, openDatabase, telegramBotGreeted } from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { BotApiRefused } from '../../src/telegram/bot-api.ts';
import { writeBotFolder } from '../../src/telegram/bot-folder.ts';
import { createBotGreeter, greetingText } from '../../src/telegram/bot-greeting.ts';
import { tempFolder } from '../temp-folder.ts';
import { waitFor } from '../tmux-harness.ts';
import { fakeBotApi } from './fake-bot-api.ts';

describe('greetingText', () => {
  it('names the session, its folder under the home folder and the card it works on', () => {
    expect(
      greetingText(
        {
          sessionName: 'test',
          folder: '/home/ada/Projects/tracker',
          card: { id: 12, title: 'test' },
        },
        '/home/ada',
      ),
    ).toBe(
      'Ready. Connected to session “test”.\nFolder: ~/Projects/tracker\nCard #12\nWrite here to talk to the session. /files lists the files it wrote.',
    );
  });

  it('adds the card title when the session goes by another name', () => {
    expect(
      greetingText(
        { sessionName: 'Login fix', folder: '/work/app', card: { id: 3, title: 'Fix login' } },
        '/home/ada',
      ),
    ).toBe(
      'Ready. Connected to session “Login fix”.\nFolder: /work/app\nCard #3: Fix login\nWrite here to talk to the session. /files lists the files it wrote.',
    );
  });

  it('leaves out the card of a session without one', () => {
    expect(greetingText({ sessionName: 'app', folder: '/home/ada', card: null }, '/home/ada')).toBe(
      'Ready. Connected to session “app”.\nFolder: ~\nWrite here to talk to the session. /files lists the files it wrote.',
    );
  });
});

describe('greeting from a bot whose chat the user never opened', () => {
  it('logs once that the user should press Start and stops trying for that bot', async () => {
    const home = tempFolder('tabline-greeting-');
    const db = openDatabase(databasePath(home));
    onTestFinished(() => {
      db.close();
    });
    const bot = addTelegramBot(db, {
      telegramBotId: '7000000001',
      username: 'tabline_00000001_bot',
      token: `7000000001:${'A'.repeat(35)}`,
    });
    writeBotFolder(home, bot, '777000123');
    const botApi = fakeBotApi();
    botApi.sendFailure = new BotApiRefused('Bad Request: chat not found');
    const logged: string[] = [];
    const greeter = createBotGreeter({
      db,
      home,
      userHome: '/home/ada',
      botApi: () => botApi,
      logFailure: (error) => logged.push(error instanceof Error ? error.message : String(error)),
    });
    const session = { sessionName: 'app', folder: '/work/app', card: null };
    greeter.greet(bot, session);
    await waitFor(() => logged.length === 1);
    greeter.greet(bot, session);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(logged).toEqual([
      '@tabline_00000001_bot could not say it is ready in Telegram: Bad Request: chat not found. Open @tabline_00000001_bot in Telegram and press Start.',
    ]);
    expect(botApi.events).toEqual(['sendMessage 777000123']);
    expect(telegramBotGreeted(db, bot.id)).toBe(false);
  });
});

describe('greeting once the chat of the bot opens', () => {
  it('says the bot is ready only after its chat has opened', async () => {
    const home = tempFolder('tabline-greeting-');
    const db = openDatabase(databasePath(home));
    onTestFinished(() => {
      db.close();
    });
    const bot = addTelegramBot(db, {
      telegramBotId: '7000000001',
      username: 'tabline_00000001_bot',
      token: `7000000001:${'A'.repeat(35)}`,
    });
    writeBotFolder(home, bot, '777000123');
    const botApi = fakeBotApi();
    const greeter = createBotGreeter({
      db,
      home,
      userHome: '/home/ada',
      botApi: () => botApi,
      logFailure: () => undefined,
    });
    const chatOpening = Promise.withResolvers<undefined>();
    greeter.greetOnceChatOpens(
      bot,
      { sessionName: 'app', folder: '/work/app', card: null },
      chatOpening.promise,
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(botApi.events).toEqual([]);
    chatOpening.resolve(undefined);
    await waitFor(() => telegramBotGreeted(db, bot.id));
    expect(botApi.events).toEqual(['sendMessage 777000123']);
  });
});
