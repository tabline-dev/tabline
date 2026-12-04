import { BotFatherBusy, BotFatherRefused, BotLimitReached } from '@tracker/core';
import type { BotCommand, BotFather, CreatedBot } from '../../src/telegram/bot-father.ts';

export interface FakeBotProfile {
  readonly botId: string;
  readonly token: string;
  name: string;
  description: string;
  about: string;
  userpic: string | null;
  commands: readonly BotCommand[];
}

export interface FakeBotFather extends BotFather {
  readonly bots: Map<string, FakeBotProfile>;
  readonly calls: string[];
  botLimit: number;
  busyForSeconds: number | null;
}

export function fakeBotFather(): FakeBotFather {
  const bots = new Map<string, FakeBotProfile>();
  const calls: string[] = [];
  let createdCount = 0;

  const attempt = <T>(call: string, work: () => T): Promise<T> => {
    calls.push(call);
    return Promise.resolve().then(() => {
      if (fake.busyForSeconds !== null) throw new BotFatherBusy(fake.busyForSeconds);
      return work();
    });
  };

  const knownBot = (username: string): FakeBotProfile => {
    const bot = bots.get(username);
    if (bot === undefined) throw new BotFatherRefused('Invalid bot selected.');
    return bot;
  };

  const create = (name: string, username: string): CreatedBot => {
    if (bots.size >= fake.botLimit) throw new BotLimitReached();
    if (bots.has(username)) throw new BotFatherRefused('Sorry, this username is already taken.');
    createdCount += 1;
    const botId = String(7_000_000_000 + createdCount);
    const token = `${botId}:${'A'.repeat(34)}${String(createdCount % 10)}`;
    bots.set(username, {
      botId,
      token,
      name,
      description: '',
      about: '',
      userpic: null,
      commands: [],
    });
    return { token, botId };
  };

  const fake: FakeBotFather = {
    bots,
    calls,
    botLimit: 20,
    busyForSeconds: null,
    createBot: (name, username) => attempt(`createBot ${username}`, () => create(name, username)),
    deleteBot: (username) =>
      attempt(`deleteBot ${username}`, () => {
        knownBot(username);
        bots.delete(username);
      }),
    setName: (username, name) =>
      attempt(`setName ${username}`, () => {
        knownBot(username).name = name;
      }),
    setDescription: (username, text) =>
      attempt(`setDescription ${username}`, () => {
        knownBot(username).description = text;
      }),
    setAbout: (username, text) =>
      attempt(`setAbout ${username}`, () => {
        knownBot(username).about = text;
      }),
    setUserpic: (username, imagePath) =>
      attempt(`setUserpic ${username}`, () => {
        knownBot(username).userpic = imagePath;
      }),
    setCommands: (username, commands) =>
      attempt(`setCommands ${username}`, () => {
        knownBot(username).commands = commands;
      }),
  };
  return fake;
}
