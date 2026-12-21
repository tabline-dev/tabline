import {
  addTelegramBot,
  bindTelegramBot,
  databasePath,
  ensureProject,
  openDatabase,
  recordSession,
  saveTelegramBotProfile,
  telegramBotProfile,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { BotApiRefused } from '../../src/telegram/bot-api.ts';
import { createBotMenuKeeper, telegramPluginCommands } from '../../src/telegram/bot-menu.ts';
import { tempFolder } from '../temp-folder.ts';
import { fakeBotApi } from './fake-bot-api.ts';

const state = { command: 'state', description: 'What the session is doing' };

function board(commands = [state]) {
  const db = openDatabase(databasePath(tempFolder('tabline-bot-menu-')));
  onTestFinished(() => {
    db.close();
  });
  saveTelegramBotProfile(db, { ...telegramBotProfile(db), commands });
  const projectId = ensureProject(db, '/work/app').id;
  const botOf = (number: number, sessionId: string | null) => {
    const bot = addTelegramBot(db, {
      telegramBotId: `700000000${String(number)}`,
      username: `tabline_0000000${String(number)}_bot`,
      token: `700000000${String(number)}:${'A'.repeat(35)}`,
    });
    if (sessionId === null) return bot;
    recordSession(db, {
      id: sessionId,
      projectId,
      tmuxTarget: `tabline-${String(number)}`,
      tmuxSocket: '/tmp/tabline-test.sock',
      tmuxServerPid: null,
      cardIdHint: null,
    });
    bindTelegramBot(db, bot.telegramBotId, sessionId);
    return bot;
  };
  const botApi = fakeBotApi();
  const logged: string[] = [];
  const keeper = createBotMenuKeeper({
    db,
    botApi: () => botApi,
    logFailure: (error) => {
      logged.push(error instanceof Error ? error.message : String(error));
    },
  });
  onTestFinished(() => {
    keeper.close();
  });
  return { db, botOf, botApi, logged, keeper };
}

const sessionOne = '0a1b2c3d-0000-4000-8000-000000000001';
const sessionTwo = '0a1b2c3d-0000-4000-8000-000000000002';

describe('the private chat menu of a session bot', () => {
  it('holds the commands of the bot profile next to the ones the Telegram plugin sets when it starts', async () => {
    const { botOf, botApi, keeper } = board();
    const bot = botOf(1, sessionOne);
    botApi.menus.set(bot.token, telegramPluginCommands);
    await keeper.check();
    expect(botApi.menus.get(bot.token)).toEqual([state, ...telegramPluginCommands]);
  });

  it('leaves a menu alone that already holds those commands', async () => {
    const { botOf, botApi, keeper } = board();
    const bot = botOf(1, sessionOne);
    botApi.menus.set(bot.token, [state, ...telegramPluginCommands]);
    await keeper.check();
    expect(botApi.events.filter((event) => event.startsWith('setMyCommands'))).toEqual([]);
  });

  it('gives back the menu of the plugin once the profile has no commands', async () => {
    const { botOf, botApi, keeper } = board([]);
    const bot = botOf(1, sessionOne);
    botApi.menus.set(bot.token, [state, ...telegramPluginCommands]);
    await keeper.check();
    expect(botApi.menus.get(bot.token)).toEqual(telegramPluginCommands);
  });

  it('skips the bots no session holds', async () => {
    const { botOf, botApi, keeper } = board();
    botOf(1, null);
    await keeper.check();
    expect(botApi.events).toEqual([]);
  });

  it('keeps going after one bot fails and logs the failure once, without the token', async () => {
    const { botOf, botApi, logged, keeper } = board();
    const broken = botOf(1, sessionOne);
    const working = botOf(2, sessionTwo);
    botApi.menuFailures.set(broken.token, new BotApiRefused(`Unauthorized ${broken.token}`));
    await keeper.check();
    await keeper.check();
    expect(botApi.menus.get(working.token)).toEqual([state, ...telegramPluginCommands]);
    expect(logged).toEqual(['@tabline_00000001_bot menu: Unauthorized <token>']);
  });
});
