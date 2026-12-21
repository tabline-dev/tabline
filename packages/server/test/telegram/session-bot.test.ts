import {
  addTelegramBot,
  attachSessionToCard,
  bindTelegramBot,
  createCard,
  databasePath,
  ensureProject,
  getSession,
  openDatabase,
  recordSession,
  telegramBotOfSession,
  updateCard,
} from '@tracker/core';
import { describe, expect, it, onTestFinished } from 'vitest';
import { botSessionNameOf, releaseSessionBot } from '../../src/telegram/session-bot.ts';
import { telegramChannel } from '../../src/telegram/telegram-channel.ts';
import { tempFolder } from '../temp-folder.ts';

const sessionId = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function sessionWithArgs(claudeArgs: readonly string[]) {
  const db = openDatabase(databasePath(tempFolder('tabline-session-bot-')));
  onTestFinished(() => {
    db.close();
  });
  recordSession(db, {
    id: sessionId,
    projectId: ensureProject(db, '/work/app').id,
    tmuxTarget: null,
    tmuxSocket: null,
    tmuxServerPid: null,
    cardIdHint: null,
    claudeArgs,
  });
  return db;
}

describe('releaseSessionBot', () => {
  it('frees the bot and drops the Telegram channel from the session launch', () => {
    const db = sessionWithArgs(['--model', 'opus', '--channels', telegramChannel]);
    const bot = addTelegramBot(db, { telegramBotId: '7000000001', username: 'u', token: 't' });
    bindTelegramBot(db, bot.telegramBotId, sessionId);
    expect(releaseSessionBot(db, sessionId, '7000000001')?.id).toBe(bot.id);
    expect(telegramBotOfSession(db, sessionId)).toBeNull();
    expect(getSession(db, sessionId).claudeArgs).toEqual(['--model', 'opus']);
  });

  it('leaves a session alone whose bot is not the one that ended', () => {
    const db = sessionWithArgs(['--channels', telegramChannel]);
    const bot = addTelegramBot(db, { telegramBotId: '7000000002', username: 'u', token: 't' });
    bindTelegramBot(db, bot.telegramBotId, sessionId);
    expect(releaseSessionBot(db, sessionId, '7000000001')).toBeNull();
    expect(telegramBotOfSession(db, sessionId)?.id).toBe(bot.id);
    expect(getSession(db, sessionId).claudeArgs).toEqual(['--channels', telegramChannel]);
  });

  it('drops the channel of a session whose board bot was already released', () => {
    const db = sessionWithArgs(['--channels', telegramChannel]);
    expect(releaseSessionBot(db, sessionId, '7000000001')).toBeNull();
    expect(getSession(db, sessionId).claudeArgs).toEqual([]);
  });
});

describe('botSessionNameOf', () => {
  it('names the bot after the card of the session, and follows a renamed card', () => {
    const db = sessionWithArgs([]);
    db.prepare("UPDATE session SET title = 'Claude summary', title_kind = 'ai-title'").run();
    const { projectId } = getSession(db, sessionId);
    const card = createCard(db, { projectId, title: 'test', createdBy: 'user' });
    attachSessionToCard(db, sessionId, card.id);
    expect(botSessionNameOf(db, sessionId)).toBe('test');
    updateCard(db, card.id, { title: 'renamed' });
    expect(botSessionNameOf(db, sessionId)).toBe('renamed');
  });

  it('names the bot after the session title when the session has no card', () => {
    const db = sessionWithArgs([]);
    db.prepare("UPDATE session SET title = 'My session', title_kind = 'custom-title'").run();
    expect(botSessionNameOf(db, sessionId)).toBe('My session');
  });

  it('falls back to the folder name only when the session has no title and no card', () => {
    const db = sessionWithArgs([]);
    expect(botSessionNameOf(db, sessionId)).toBe('app');
  });

  it('has no name for a session it does not know', () => {
    const db = sessionWithArgs([]);
    expect(botSessionNameOf(db, 'missing')).toBeNull();
  });
});
