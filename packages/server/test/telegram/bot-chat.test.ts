import type { DatabaseSync } from 'node:sqlite';
import {
  addTelegramBot,
  databasePath,
  openDatabase,
  type TelegramBot,
  telegramBotChatOpened,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { BotApiRefused } from '../../src/telegram/bot-api.ts';
import {
  type BotChatOptions,
  createBotChatOpener,
  defaultBotChatWaits,
} from '../../src/telegram/bot-chat.ts';
import { tempFolder } from '../temp-folder.ts';
import { type FakeBotApi, fakeBotApi } from './fake-bot-api.ts';

const token = `7000000001:${'A'.repeat(35)}`;

interface ChatSetup {
  readonly db: DatabaseSync;
  readonly bot: TelegramBot;
  readonly botApi: FakeBotApi;
  readonly started: string[];
  readonly logged: unknown[];
  readonly open: (bot: TelegramBot) => Promise<void>;
}

function chatSetup(overrides: Partial<BotChatOptions> = {}): ChatSetup {
  const db = openDatabase(databasePath(tempFolder('tabline-bot-chat-')));
  onTestFinished(() => {
    if (db.isOpen) db.close();
  });
  const bot = addTelegramBot(db, {
    telegramBotId: '7000000001',
    username: 'tabline_00000001_bot',
    token,
  });
  const botApi = fakeBotApi();
  const started: string[] = [];
  const logged: unknown[] = [];
  const open = createBotChatOpener({
    db,
    isSignedIn: () => true,
    startBot: (username, startParam) => {
      started.push(`${username} ${startParam}`);
      botApi.events.push(`startBot ${username}`);
      botApi.queueUpdate(token, `/start ${startParam}`);
      return Promise.resolve();
    },
    botApi: () => botApi,
    logFailure: (error) => logged.push(error),
    waits: { startMs: 1000, updatesMs: 50 },
    ...overrides,
  });
  return { db, bot, botApi, started, logged, open };
}

function messagesOf(logged: readonly unknown[]): string[] {
  return logged.map((error) => (error instanceof Error ? error.message : String(error)));
}

describe('opening the chat of a bot', () => {
  it('presses Start in the bot from the account and confirms the /start it sent', async () => {
    const { db, bot, botApi, started, logged, open } = chatSetup();
    await open(bot);
    expect(started).toEqual(['tabline_00000001_bot board']);
    expect(botApi.events).toEqual([
      'startBot tabline_00000001_bot',
      'getUpdates from the start',
      'getUpdates 102',
    ]);
    expect(botApi.waitingUpdates(token)).toEqual([]);
    expect(telegramBotChatOpened(db, bot.id)).toBe(true);
    expect(logged).toEqual([]);
  });

  it('keeps a message the user sends right after the /start for the session', async () => {
    let lateBotApi: FakeBotApi | null = null;
    const { bot, botApi, logged, open } = chatSetup({
      startBot: () => {
        lateBotApi?.queueUpdate(token, '/start board');
        lateBotApi?.queueUpdate(token, 'hello from the user');
        return Promise.resolve();
      },
    });
    lateBotApi = botApi;
    await open(bot);
    expect(botApi.events).toEqual(['getUpdates from the start', 'getUpdates 102']);
    expect(botApi.waitingUpdates(token).map((update) => update.text)).toEqual([
      'hello from the user',
    ]);
    expect(logged).toEqual([]);
  });

  it('confirms nothing when a message came before the /start, so the message is not lost and the session sees the /start too', async () => {
    const { bot, botApi, logged, open } = chatSetup();
    botApi.queueUpdate(token, 'hello');
    await open(bot);
    expect(botApi.events).toEqual(['startBot tabline_00000001_bot', 'getUpdates from the start']);
    expect(botApi.waitingUpdates(token).map((update) => update.text)).toEqual([
      'hello',
      '/start board',
    ]);
    expect(logged).toEqual([]);
  });

  it('opens a chat only once', async () => {
    const { bot, started, open } = chatSetup();
    await Promise.all([open(bot), open(bot)]);
    await open(bot);
    expect(started).toHaveLength(1);
  });

  it('does nothing while no account is signed in', async () => {
    const { db, bot, botApi, started, logged, open } = chatSetup({ isSignedIn: () => false });
    await open(bot);
    expect(started).toEqual([]);
    expect(botApi.events).toEqual([]);
    expect(telegramBotChatOpened(db, bot.id)).toBe(false);
    expect(logged).toEqual([]);
  });

  it('logs a refused Start without the token and leaves the chat to open next time', async () => {
    const { db, bot, botApi, logged, open } = chatSetup({
      startBot: () => Promise.reject(new Error(`refused for ${token}`)),
    });
    await expect(open(bot)).resolves.toBeUndefined();
    expect(botApi.events).toEqual([]);
    expect(telegramBotChatOpened(db, bot.id)).toBe(false);
    expect(messagesOf(logged)).toEqual([
      '@tabline_00000001_bot could not open its chat in Telegram: refused for <token>',
    ]);
  });

  it('gives up on a Start that takes too long', async () => {
    const { db, bot, logged, open } = chatSetup({
      startBot: () => new Promise<void>(() => undefined),
      waits: { startMs: 20, updatesMs: 50 },
    });
    await open(bot);
    expect(telegramBotChatOpened(db, bot.id)).toBe(false);
    expect(messagesOf(logged)[0]).toContain('@tabline_00000001_bot could not open its chat');
  });

  it('keeps the chat open and logs without the token when the /start cannot be confirmed', async () => {
    const { db, bot, botApi, logged, open } = chatSetup();
    botApi.updatesFailure = new Error(`fetch failed for /bot${token}/getUpdates`);
    await open(bot);
    expect(telegramBotChatOpened(db, bot.id)).toBe(true);
    const messages = messagesOf(logged);
    expect(messages).toEqual([
      '@tabline_00000001_bot could not confirm its /start in Telegram: fetch failed for /bot<token>/getUpdates',
    ]);
  });

  it('gives way quietly when the Telegram channel of the session starts reading the updates of the bot', async () => {
    const { db, bot, botApi, logged, open } = chatSetup();
    botApi.updatesFailure = new BotApiRefused(
      'Conflict: terminated by other getUpdates request; make sure that only one bot instance is running',
    );
    await open(bot);
    expect(telegramBotChatOpened(db, bot.id)).toBe(true);
    expect(logged).toEqual([]);
  });

  it('still logs a refusal of the updates that is not a conflict with another reader', async () => {
    const { bot, botApi, logged, open } = chatSetup();
    botApi.updatesFailure = new BotApiRefused('Unauthorized');
    await open(bot);
    expect(messagesOf(logged)).toEqual([
      '@tabline_00000001_bot could not confirm its /start in Telegram: Unauthorized',
    ]);
  });

  it('logs when the /start never arrives', async () => {
    const { db, bot, logged, open } = chatSetup({ startBot: () => Promise.resolve() });
    await open(bot);
    expect(telegramBotChatOpened(db, bot.id)).toBe(true);
    expect(messagesOf(logged)[0]).toContain('@tabline_00000001_bot could not confirm its /start');
  });

  it('waits in one long poll for a /start Telegram delivers seconds after Start was pressed', async () => {
    let botApi: FakeBotApi | null = null;
    const setup = chatSetup({
      startBot: () => {
        setTimeout(() => {
          botApi?.queueUpdate(token, '/start board');
        }, 1500);
        return Promise.resolve();
      },
      waits: { startMs: 1000, updatesMs: 4000 },
    });
    botApi = setup.botApi;
    await setup.open(setup.bot);
    expect(setup.logged).toEqual([]);
    expect(setup.botApi.waitingUpdates(token)).toEqual([]);
    expect(setup.botApi.pollWaits[0]).toBeGreaterThanOrEqual(3);
    expect(setup.botApi.pollWaits).toHaveLength(2);
  }, 10_000);

  it('waits up to ten seconds for the /start by default', () => {
    expect(defaultBotChatWaits.updatesMs).toBe(10_000);
  });

  it('confirms nothing when the /start never arrives, so waiting messages reach the session', async () => {
    const { bot, botApi, logged, open } = chatSetup({
      startBot: () => Promise.resolve(),
      waits: { startMs: 1000, updatesMs: 0 },
    });
    botApi.queueUpdate(token, 'hello');
    await open(bot);
    expect(botApi.events).toEqual(['getUpdates from the start']);
    expect(botApi.waitingUpdates(token).map((update) => update.text)).toEqual(['hello']);
    expect(messagesOf(logged)[0]).toContain('no /start arrived within 0 ms');
  });

  it('long-polls at least a second when less than a second of the wait is left', async () => {
    const { bot, botApi, open } = chatSetup({
      startBot: () => Promise.resolve(),
      waits: { startMs: 1000, updatesMs: 50 },
    });
    await open(bot);
    expect(botApi.pollWaits).toEqual([1]);
  });

  it('pauses between reads while unconfirmed messages make every poll return at once', async () => {
    const { bot, botApi, open } = chatSetup({
      startBot: () => Promise.resolve(),
      waits: { startMs: 1000, updatesMs: 1500 },
    });
    botApi.queueUpdate(token, 'hello');
    await open(bot);
    expect(botApi.pollWaits.length).toBeLessThanOrEqual(3);
    expect(botApi.waitingUpdates(token).map((update) => update.text)).toEqual(['hello']);
  }, 5000);
});
