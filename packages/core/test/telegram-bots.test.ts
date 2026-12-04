import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ensureProject } from '../src/projects.ts';
import { recordSession } from '../src/sessions.ts';
import {
  addTelegramBot,
  bindTelegramBot,
  countTelegramBots,
  freeTelegramBots,
  releaseTelegramBotOfSession,
  telegramBotOfSession,
} from '../src/telegram-bots.ts';
import { tempDatabase } from './temp-database.ts';

const firstSession = '0a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';
const secondSession = '1a1b2c3d-0a1b-4c3d-8a1b-2c3d0a1b2c3d';

function withSessions(): DatabaseSync {
  const db = tempDatabase();
  const projectId = ensureProject(db, '/work/app').id;
  for (const id of [firstSession, secondSession]) {
    recordSession(db, {
      id,
      projectId,
      tmuxTarget: null,
      tmuxSocket: null,
      tmuxServerPid: null,
      cardIdHint: null,
    });
  }
  return db;
}

function addBot(db: DatabaseSync, number: number) {
  return addTelegramBot(db, {
    telegramBotId: String(7_000_000_000 + number),
    username: `trk_0000000${String(number)}_bot`,
    token: `${String(7_000_000_000 + number)}:${'A'.repeat(35)}`,
  });
}

function releasedAt(db: DatabaseSync, botId: number, when: string): void {
  db.prepare('UPDATE telegram_bot SET released_at = ? WHERE id = ?').run(when, botId);
}

describe('telegram bot pool', () => {
  it('stores a created bot as free and never used', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    expect(bot).toMatchObject({
      telegramBotId: '7000000001',
      username: 'trk_00000001_bot',
      token: `7000000001:${'A'.repeat(35)}`,
      sessionId: null,
      releasedAt: null,
    });
    expect(freeTelegramBots(db)).toEqual([bot]);
    expect(countTelegramBots(db)).toBe(1);
  });

  it('binds a bot to a session and no longer counts it as free', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    expect(telegramBotOfSession(db, firstSession)).toMatchObject({
      id: bot.id,
      sessionId: firstSession,
    });
    expect(freeTelegramBots(db)).toEqual([]);
  });

  it('moves a bound bot to the session that binds it next', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    bindTelegramBot(db, bot.telegramBotId, secondSession);
    expect(telegramBotOfSession(db, firstSession)).toBeNull();
    expect(telegramBotOfSession(db, secondSession)?.id).toBe(bot.id);
  });

  it('keeps one bot per session, freeing the one the session had before', () => {
    const db = withSessions();
    const first = addBot(db, 1);
    const second = addBot(db, 2);
    bindTelegramBot(db, first.telegramBotId, firstSession);
    bindTelegramBot(db, second.telegramBotId, firstSession);
    expect(telegramBotOfSession(db, firstSession)?.id).toBe(second.id);
    expect(freeTelegramBots(db).map((bot) => bot.id)).toEqual([first.id]);
  });

  it('ignores binding a bot it does not know', () => {
    const db = withSessions();
    expect(bindTelegramBot(db, '123', firstSession)).toBeNull();
    expect(telegramBotOfSession(db, firstSession)).toBeNull();
  });

  it('releases the bot of a session and records when', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    const released = releaseTelegramBotOfSession(db, firstSession);
    expect(released).toMatchObject({ id: bot.id, sessionId: null });
    expect(released?.releasedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(telegramBotOfSession(db, firstSession)).toBeNull();
    expect(freeTelegramBots(db).map((free) => free.id)).toEqual([bot.id]);
  });

  it('releases nothing for a session without a bot', () => {
    const db = withSessions();
    addBot(db, 1);
    expect(releaseTelegramBotOfSession(db, firstSession)).toBeNull();
  });

  it('offers released bots oldest first, before bots never used', () => {
    const db = withSessions();
    const neverUsed = addBot(db, 1);
    const releasedLater = addBot(db, 2);
    const releasedEarlier = addBot(db, 3);
    releasedAt(db, releasedLater.id, '2026-12-02T10:00:00.000Z');
    releasedAt(db, releasedEarlier.id, '2026-12-01T10:00:00.000Z');
    expect(freeTelegramBots(db).map((bot) => bot.id)).toEqual([
      releasedEarlier.id,
      releasedLater.id,
      neverUsed.id,
    ]);
  });

  it('frees the bot of a session that is deleted', () => {
    const db = withSessions();
    const bot = addBot(db, 1);
    bindTelegramBot(db, bot.telegramBotId, firstSession);
    db.prepare('DELETE FROM session WHERE id = ?').run(firstSession);
    expect(freeTelegramBots(db).map((free) => free.id)).toEqual([bot.id]);
  });
});
